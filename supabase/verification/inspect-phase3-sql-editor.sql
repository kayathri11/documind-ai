-- Supabase SQL Editor. Run this entire single SELECT to return one catalog_report JSONB cell.
-- Catalog metadata only. The two guarded lookups read only documents bucket settings and migration versions.
with
targets(schema_name, table_name, inspect_access, inspect_triggers) as (
  values
    ('public', 'profiles', true, true),
    ('public', 'documents', true, true),
    ('public', 'conversations', true, true),
    ('public', 'messages', true, true),
    ('public', 'documind_upload_windows', true, false),
    ('public', 'documind_upload_keys', true, false),
    ('auth', 'users', false, true),
    ('storage', 'buckets', true, false),
    ('storage', 'objects', true, false),
    ('supabase_migrations', 'schema_migrations', false, false)
),
catalog as (
  select t.*, pg_catalog.format('%I.%I', t.schema_name, t.table_name) as relation,
         n.oid as schema_oid, c.oid, c.relowner, c.relacl, c.relkind,
         c.relispartition, c.relrowsecurity, c.relforcerowsecurity,
         exists (
           select 1 from pg_catalog.pg_inherits i
           where c.oid in (i.inhrelid, i.inhparent)
         ) as inherited
  from targets t
  left join pg_catalog.pg_namespace n on n.nspname = t.schema_name
  left join pg_catalog.pg_class c on c.relnamespace = n.oid and c.relname = t.table_name
),
role_labels as (
  select oid, case
    when rolname in ('anon', 'authenticated', 'service_role', 'authenticator', 'postgres',
                     'supabase_admin', 'supabase_auth_admin', 'supabase_storage_admin')
      then rolname::text
    else 'custom_role_oid:' || oid::text
  end as label, rolbypassrls
  from pg_catalog.pg_roles
),
relations as (
  select relation, oid is not null as present, relkind as relation_kind,
         relispartition as is_partition, inherited,
         relrowsecurity as rls_enabled, relforcerowsecurity as rls_forced
  from catalog
),
attributes as (
  select c.relation, c.oid as relation_oid, a.attnum, a.attname::text as column_name,
         a.atttypid as type_oid, pg_catalog.format_type(a.atttypid, a.atttypmod) as column_type,
         a.attnotnull as not_null, ty.typnotnull as domain_not_null,
         a.attidentity as identity_kind, a.attgenerated as generated_kind,
         a.atthasdef or ty.typdefaultbin is not null as has_default, a.attacl
  from catalog c
  join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
  join pg_catalog.pg_type ty on ty.oid = a.atttypid
),
application_columns as (
  select relation, attnum as ordinal_position, column_name, column_type, not_null,
         domain_not_null, identity_kind, generated_kind, has_default
  from attributes
  where relation in ('public.profiles', 'public.documents', 'public.conversations', 'public.messages')
),
table_grants as (
  select c.relation, coalesce(r.label, 'PUBLIC') as grantee, acl.privilege_type, acl.is_grantable
  from catalog c
  cross join lateral pg_catalog.aclexplode(coalesce(c.relacl, pg_catalog.acldefault('r', c.relowner))) acl
  left join role_labels r on r.oid = acl.grantee
  where c.inspect_access
),
column_grants as (
  select a.relation, a.column_name, coalesce(r.label, 'PUBLIC') as grantee,
         acl.privilege_type, acl.is_grantable
  from attributes a
  join catalog c on c.oid = a.relation_oid and c.inspect_access
  cross join lateral pg_catalog.aclexplode(a.attacl) acl
  left join role_labels r on r.oid = acl.grantee
),
role_memberships as (
  select member.label as member_role, parent.label as granted_role,
         parent.rolbypassrls as granted_role_bypasses_rls
  from pg_catalog.pg_auth_members m
  join role_labels member on member.oid = m.member
  join role_labels parent on parent.oid = m.roleid
  where member.label in ('anon', 'authenticated', 'service_role', 'authenticator')
),
constraints as (
  select c.relation, con.conname as constraint_name, con.contype as kind,
         array(
           select a.attname::text from unnest(con.conkey) with ordinality k(attnum, ord)
           join pg_catalog.pg_attribute a on a.attrelid = con.conrelid and a.attnum = k.attnum order by k.ord
         ) as columns,
         case when ref.oid is not null then pg_catalog.format('%I.%I', ns.nspname, ref.relname) end as referenced_relation,
         array(
           select a.attname::text from unnest(con.confkey) with ordinality k(attnum, ord)
           join pg_catalog.pg_attribute a on a.attrelid = con.confrelid and a.attnum = k.attnum order by k.ord
         ) as referenced_columns,
         case con.confdeltype when 'c' then 'cascade' when 'r' then 'restrict' when 'a' then 'no action'
              when 'n' then 'set null' when 'd' then 'set default' end as on_delete,
         con.convalidated as validated, con.condeferrable as deferrable
  from catalog c
  join pg_catalog.pg_constraint con on con.conrelid = c.oid
  left join pg_catalog.pg_class ref on ref.oid = con.confrelid
  left join pg_catalog.pg_namespace ns on ns.oid = ref.relnamespace
  where c.schema_name = 'public'
),
policies as (
  select c.relation, p.polname as policy_name, p.polpermissive as permissive,
         array(
           select coalesce(r.label, 'PUBLIC')
           from unnest(p.polroles) as pr(role_oid)
           left join role_labels r on r.oid = pr.role_oid
           order by coalesce(r.label, 'PUBLIC')
         ) as roles,
         case p.polcmd when 'r' then 'SELECT' when 'a' then 'INSERT' when 'w' then 'UPDATE'
                       when 'd' then 'DELETE' when '*' then 'ALL' end as command,
         p.polqual is not null as has_using, p.polwithcheck is not null as has_with_check,
         position('auth.uid()' in rule_text.summary) > 0 as mentions_auth_uid,
         position('''documents''' in rule_text.summary) > 0 as mentions_documents_bucket
  from catalog c
  join pg_catalog.pg_policy p on p.polrelid = c.oid
  cross join lateral (
    select coalesce(pg_catalog.pg_get_expr(p.polqual, p.polrelid), '') || ' ' ||
           coalesce(pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid), '') as summary
  ) rule_text
  where c.inspect_access
),
triggers as (
  select c.relation, t.tgname as trigger_name, t.tgenabled as enabled_mode,
         concat_ws(',', case when (t.tgtype & 4) <> 0 then 'INSERT' end,
           case when (t.tgtype & 16) <> 0 then 'UPDATE' end,
           case when (t.tgtype & 8) <> 0 then 'DELETE' end,
           case when (t.tgtype & 32) <> 0 then 'TRUNCATE' end) as events,
         case when (t.tgtype & 2) <> 0 then 'BEFORE'
              when (t.tgtype & 64) <> 0 then 'INSTEAD OF' else 'AFTER' end as timing,
         pg_catalog.format('%I.%I', ns.nspname, p.proname) as trigger_function,
         p.prosecdef as security_definer
  from catalog c
  join pg_catalog.pg_trigger t on t.tgrelid = c.oid and not t.tgisinternal
  join pg_catalog.pg_proc p on p.oid = t.tgfoid
  join pg_catalog.pg_namespace ns on ns.oid = p.pronamespace
  where c.inspect_triggers
),
rules(table_name, column_name, type_name, allow_missing) as (
  values
    ('profiles','id','uuid',false), ('profiles','full_name','text',false), ('profiles','created_at','timestamptz',true),
    ('documents','id','uuid',false), ('documents','user_id','uuid',false), ('documents','file_name','text',false),
    ('documents','file_path','text',false), ('documents','file_size','bigint',false), ('documents','status','text',false),
    ('documents','created_at','timestamptz',false), ('conversations','id','uuid',false),
    ('conversations','document_id','uuid',false), ('conversations','user_id','uuid',false),
    ('conversations','title','text',false), ('conversations','created_at','timestamptz',false),
    ('messages','id','uuid',false), ('messages','conversation_id','uuid',false), ('messages','role','text',false),
    ('messages','content','text',false), ('messages','created_at','timestamptz',false)
),
app_targets as (
  select * from catalog c
  where c.schema_name = 'public' and exists (select 1 from rules r where r.table_name = c.table_name)
),
schema_findings as (
  select c.relation, null::text as column_name, 'table absent, migration would create it' as finding
  from app_targets c where c.oid is null
  union all
  select c.relation, null, 'table shape unsupported'
  from app_targets c where c.relkind <> 'r' or c.relispartition or c.inherited
  union all
  select c.relation, 'id', 'non-deferrable validated primary key on id required'
  from app_targets c where c.oid is not null and not exists (
    select 1 from pg_catalog.pg_constraint con
    join attributes a on a.relation_oid = c.oid and a.column_name = 'id'
    where con.conrelid = c.oid and con.contype = 'p' and con.conkey = array[a.attnum]
      and con.convalidated and not con.condeferrable
  )
  union all
  select c.relation, r.column_name, case
    when a.attnum is null and r.allow_missing then 'column absent, migration would add it'
    else 'required column missing, generated, or incompatible with type ' || r.type_name end
  from app_targets c join rules r on r.table_name = c.table_name
  left join attributes a on a.relation_oid = c.oid and a.column_name = r.column_name
  where c.oid is not null and (
    a.attnum is null or a.identity_kind <> '' or a.generated_kind <> ''
    or (a.type_oid <> r.type_name::regtype and not (r.column_name = 'file_size' and a.type_oid = 'integer'::regtype))
  )
  union all
  select c.relation, a.column_name, 'unknown required column without a default'
  from app_targets c join attributes a on a.relation_oid = c.oid
  where (a.not_null or a.domain_not_null) and not a.has_default and a.identity_kind = '' and a.generated_kind = ''
    and not exists (select 1 from rules r where r.table_name = c.table_name and r.column_name = a.column_name)
  union all
  select c.relation, a.column_name, 'Phase 3 column already exists, reconcile migration history'
  from app_targets c join attributes a on a.relation_oid = c.oid
  where c.table_name = 'documents' and a.column_name in ('storage_state', 'content_sha256', 'upload_touched_at')
  union all
  select c.relation, null, case
    when c.oid is null then 'Supabase Storage relation is missing'
    else 'blocked: RLS is disabled on this Supabase Storage relation'
  end
  from catalog c where c.schema_name = 'storage' and (c.oid is null or not c.relrowsecurity)
),
intended_fks(source_relation, source_columns, target_relation, target_columns, on_delete) as (
  values
    ('public.profiles', array['id'], 'auth.users', array['id'], 'cascade'),
    ('public.documents', array['user_id'], 'auth.users', array['id'], 'restrict'),
    ('public.conversations', array['document_id','user_id'], 'public.documents', array['id','user_id'], 'cascade'),
    ('public.messages', array['conversation_id'], 'public.conversations', array['id'], 'cascade')
),
fk_comparison as (
  select i.*, c.constraint_name, c.on_delete as existing_on_delete, case
    when c.constraint_name is null then 'migration would add the expected foreign key'
    when c.columns <> i.source_columns or c.referenced_relation is distinct from i.target_relation
      or c.referenced_columns <> i.target_columns then 'overlapping incompatible foreign key requires review'
    when c.on_delete is distinct from i.on_delete then 'recognized foreign key would change delete action'
    else 'recognized foreign key would be rebuilt and validated'
  end as finding
  from intended_fks i
  left join constraints c on c.relation = i.source_relation and c.kind = 'f' and c.columns && i.source_columns
),
phase3_names as (
  select 'relation' as kind, c.relname::text as object_name
  from pg_catalog.pg_class c join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and left(c.relname::text, 9) = 'documind_'
  union all
  select 'function', p.proname::text
  from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and left(p.proname::text, 9) = 'documind_'
),
optional_columns(relation, column_name, permitted_types) as (
  values
    ('storage.buckets', 'id', array['text'::regtype, 'varchar'::regtype]::oid[]),
    ('storage.buckets', 'public', array['boolean'::regtype]::oid[]),
    ('storage.buckets', 'file_size_limit', array['integer'::regtype, 'bigint'::regtype]::oid[]),
    ('storage.buckets', 'allowed_mime_types', array['text[]'::regtype]::oid[]),
    ('supabase_migrations.schema_migrations', 'version', array['text'::regtype, 'varchar'::regtype]::oid[])
),
optional_access as (
  select c.relation, case
    when c.oid is null then 'relation_missing'
    when c.relkind <> 'r' or c.relispartition or c.inherited then 'unsupported_relation'
    when not pg_catalog.has_schema_privilege(c.schema_oid, 'USAGE') then 'insufficient_privilege'
    when exists (
      select 1 from optional_columns r
      left join attributes a on a.relation_oid = c.oid and a.column_name = r.column_name
      where r.relation = c.relation and (a.attnum is null or not (a.type_oid = any(r.permitted_types)))
    ) then 'unsupported_columns'
    when exists (
      select 1 from optional_columns r
      join attributes a on a.relation_oid = c.oid and a.column_name = r.column_name
      where r.relation = c.relation and not pg_catalog.has_column_privilege(c.oid, a.attnum, 'SELECT')
    ) then 'insufficient_privilege'
    else 'readable' end as access_state
  from catalog c where exists (select 1 from optional_columns r where r.relation = c.relation)
),
bucket as (
  select a.access_state, x.payload::jsonb as settings
  from optional_access a
  left join lateral xmltable('/table/row' passing case
    when a.relation = 'storage.buckets' and a.access_state = 'readable' then pg_catalog.query_to_xml($bucket$
      select jsonb_build_object(
        'id', 'documents',
        'public', b.public,
        'file_size_limit', b.file_size_limit,
        'allowed_mime_types', case when b.allowed_mime_types is not null then
          to_jsonb(array(
            select case when mime ~ '^[a-zA-Z0-9.+-]+/([a-zA-Z0-9.+-]+|[*])$' or mime = '*/*'
                        then mime else '[redacted]' end
            from unnest(b.allowed_mime_types) as m(mime)
          )) end,
        'finding', case when b.public is distinct from false then 'blocked: existing bucket must be private'
                        when b.file_size_limit < 10485760 then 'review: bucket limit is below the app cap'
                        when b.allowed_mime_types is not null
                         and not (b.allowed_mime_types && array['application/pdf', 'application/*', '*/*'])
                          then 'review: existing MIME rules may reject PDFs'
                        else 'retain current bucket settings' end
      )::text as payload
      from only storage.buckets b where b.id = 'documents'
    $bucket$, false, false, '') end columns payload text path 'payload') as x on true
  where a.relation = 'storage.buckets'
),
history as (
  select a.access_state, coalesce(x.payload::jsonb, '[]'::jsonb) as versions
  from optional_access a
  left join lateral xmltable('/table/row' passing case
    when a.relation = 'supabase_migrations.schema_migrations' and a.access_state = 'readable' then pg_catalog.query_to_xml($history$
      select coalesce(jsonb_agg(jsonb_build_object(
        'version', version,
        'phase3_version_needs_reconciliation', version in ('20261224000100', '20261224000200', '20261224000300')
      ) order by version), '[]'::jsonb)::text as payload
      from only supabase_migrations.schema_migrations
      where version ~ '^[0-9]{1,20}$'
    $history$, false, false, '') end columns payload text path 'payload') as x on true
  where a.relation = 'supabase_migrations.schema_migrations'
)
select jsonb_build_object(
  'report_version', 1,
  'postgres_version', pg_catalog.current_setting('server_version'),
  'target_migration', '20261224000300',
  'relations', coalesce((select jsonb_agg(to_jsonb(v) order by relation) from relations v), '[]'::jsonb),
  'application_columns', coalesce((select jsonb_agg(to_jsonb(v) order by relation, ordinal_position) from application_columns v), '[]'::jsonb),
  'table_grants', coalesce((select jsonb_agg(to_jsonb(v) order by relation, grantee, privilege_type) from table_grants v), '[]'::jsonb),
  'column_grants', coalesce((select jsonb_agg(to_jsonb(v) order by relation, column_name, grantee, privilege_type) from column_grants v), '[]'::jsonb),
  'role_memberships', coalesce((select jsonb_agg(to_jsonb(v) order by member_role, granted_role) from role_memberships v), '[]'::jsonb),
  'constraints', coalesce((select jsonb_agg(to_jsonb(v) order by relation, constraint_name) from constraints v), '[]'::jsonb),
  'rls_policies', coalesce((select jsonb_agg(to_jsonb(v) order by relation, policy_name) from policies v), '[]'::jsonb),
  'triggers', coalesce((select jsonb_agg(to_jsonb(v) order by relation, trigger_name) from triggers v), '[]'::jsonb),
  'documents_bucket', (select jsonb_build_object(
    'access_state', access_state, 'bucket_visible', case when access_state = 'readable' then settings is not null end,
    'settings', settings
  ) from bucket),
  'migration_history', (select to_jsonb(v) from history v),
  'migration_comparison', jsonb_build_object(
    'schema_findings', coalesce((select jsonb_agg(to_jsonb(v) order by relation, column_name, finding) from schema_findings v), '[]'::jsonb),
    'foreign_key_findings', coalesce((select jsonb_agg(to_jsonb(v) order by source_relation, constraint_name) from fk_comparison v), '[]'::jsonb),
    'phase3_named_objects', coalesce((select jsonb_agg(to_jsonb(v) order by kind, object_name) from phase3_names v), '[]'::jsonb)
  )
) as catalog_report;
