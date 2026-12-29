-- Use an authorized database connection. Report catalog metadata only.
-- Apply no migrations. No user rows, stored object names, or raw expressions are exported.
\set ON_ERROR_STOP on
begin transaction read only;
set local statement_timeout = '15s';
set local lock_timeout = '2s';

select current_setting('server_version') as postgres_version,
       current_setting('transaction_read_only') as read_only;

\echo Phase 3 relation presence and RLS
with targets(relation) as (values ('public.profiles'), ('public.documents'), ('public.conversations'),
  ('public.messages'), ('public.documind_upload_windows'), ('public.documind_upload_keys'),
  ('auth.users'), ('storage.buckets'), ('storage.objects'), ('supabase_migrations.schema_migrations'))
select t.relation, c.relkind, c.relispartition, c.relrowsecurity, c.relforcerowsecurity,
       exists (select 1 from pg_inherits i where i.inhrelid = c.oid or i.inhparent = c.oid) as inherited
from targets t left join pg_class c on c.oid = to_regclass(t.relation) order by t.relation;

\echo Application columns and grants
select format('%I.%I', n.nspname, c.relname) as relation, a.attname as column_name,
       format_type(a.atttypid, a.atttypmod) as column_type, a.attnotnull as not_null,
       a.attidentity as identity_kind, a.attgenerated as generated_kind,
       a.atthasdef or t.typdefaultbin is not null as has_default
from pg_class c join pg_namespace n on n.oid = c.relnamespace
join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
join pg_type t on t.oid = a.atttypid
where n.nspname = 'public' and c.relname in ('profiles', 'documents', 'conversations', 'messages')
order by relation, a.attnum;

select n.nspname as table_schema, c.relname as table_name,
       coalesce(r.rolname::text, 'PUBLIC') as grantee, acl.privilege_type, acl.is_grantable
from pg_class c join pg_namespace n on n.oid = c.relnamespace
cross join lateral aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) acl
left join pg_roles r on r.oid = acl.grantee
where (n.nspname = 'public' and c.relname in ('profiles', 'documents', 'conversations', 'messages',
          'documind_upload_windows', 'documind_upload_keys'))
   or (n.nspname = 'storage' and c.relname in ('buckets', 'objects'))
order by table_schema, table_name, grantee, acl.privilege_type;

select c.oid::regclass as relation, a.attname as column_name,
       coalesce(r.rolname::text, 'PUBLIC') as grantee, acl.privilege_type, acl.is_grantable
from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
cross join lateral aclexplode(a.attacl) acl left join pg_roles r on r.oid = acl.grantee
where a.attnum > 0 and not a.attisdropped
  and ((n.nspname = 'public' and c.relname in ('profiles', 'documents', 'conversations', 'messages',
           'documind_upload_windows', 'documind_upload_keys'))
       or (n.nspname = 'storage' and c.relname in ('buckets', 'objects')))
order by relation, column_name, grantee, acl.privilege_type;

select member.rolname as member_role, parent.rolname as granted_role, parent.rolbypassrls as granted_role_bypasses_rls
from pg_auth_members m join pg_roles member on member.oid = m.member join pg_roles parent on parent.oid = m.roleid
where member.rolname in ('anon', 'authenticated', 'service_role', 'authenticator')
order by member_role, granted_role;

\echo Constraints and foreign-key actions
select src.oid::regclass as relation, con.conname as constraint_name, con.contype as kind,
       array(select att.attname::text from unnest(con.conkey) with ordinality k(attnum, ord)
             join pg_attribute att on att.attrelid = con.conrelid and att.attnum = k.attnum order by k.ord) as columns,
       nullif(con.confrelid, 0)::regclass as referenced_relation,
       array(select att.attname::text from unnest(con.confkey) with ordinality k(attnum, ord)
             join pg_attribute att on att.attrelid = con.confrelid and att.attnum = k.attnum order by k.ord) as referenced_columns,
       case con.confdeltype when 'c' then 'cascade' when 'r' then 'restrict' when 'a' then 'no action'
            when 'n' then 'set null' when 'd' then 'set default' end as on_delete,
       con.convalidated, con.condeferrable
from pg_constraint con join pg_class src on src.oid = con.conrelid join pg_namespace n on n.oid = src.relnamespace
where n.nspname = 'public' and src.relname in ('profiles', 'documents', 'conversations', 'messages',
  'documind_upload_windows', 'documind_upload_keys')
order by relation, constraint_name;

\echo RLS and triggers, with expressions and trigger arguments excluded
select schemaname, tablename, policyname, permissive, roles, cmd,
       qual is not null as has_using, with_check is not null as has_with_check,
       position('auth.uid()' in coalesce(qual, '') || coalesce(with_check, '')) > 0 as references_auth_uid,
       position('''documents''' in coalesce(qual, '') || coalesce(with_check, '')) > 0 as references_documents_bucket
from pg_policies
where (schemaname = 'public' and tablename in ('profiles', 'documents', 'conversations', 'messages',
          'documind_upload_windows', 'documind_upload_keys'))
   or (schemaname = 'storage' and tablename in ('buckets', 'objects'))
order by schemaname, tablename, policyname;

select c.oid::regclass as relation, t.tgname as trigger_name, t.tgenabled as enabled_mode,
       concat_ws(',', case when (t.tgtype & 4) <> 0 then 'INSERT' end,
         case when (t.tgtype & 16) <> 0 then 'UPDATE' end,
         case when (t.tgtype & 8) <> 0 then 'DELETE' end,
         case when (t.tgtype & 32) <> 0 then 'TRUNCATE' end) as events,
       case when (t.tgtype & 2) <> 0 then 'BEFORE'
            when (t.tgtype & 64) <> 0 then 'INSTEAD OF' else 'AFTER' end as timing,
       format('%I.%I', fn.nspname, p.proname) as trigger_function, p.prosecdef as security_definer
from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace
join pg_proc p on p.oid = t.tgfoid join pg_namespace fn on fn.oid = p.pronamespace
where not t.tgisinternal and ((n.nspname = 'auth' and c.relname = 'users')
  or (n.nspname = 'public' and c.relname in ('profiles', 'documents', 'conversations', 'messages')))
order by relation, trigger_name;

\echo Consolidated migration comparison
with rules(relation, column_name, type_name, allow_missing) as (values
  ('profiles','id','uuid',false), ('profiles','full_name','text',false), ('profiles','created_at','timestamptz',true),
  ('documents','id','uuid',false), ('documents','user_id','uuid',false), ('documents','file_name','text',false),
  ('documents','file_path','text',false), ('documents','file_size','bigint',false), ('documents','status','text',false),
  ('documents','created_at','timestamptz',false), ('conversations','id','uuid',false),
  ('conversations','document_id','uuid',false), ('conversations','user_id','uuid',false),
  ('conversations','title','text',false), ('conversations','created_at','timestamptz',false),
  ('messages','id','uuid',false), ('messages','conversation_id','uuid',false), ('messages','role','text',false),
  ('messages','content','text',false), ('messages','created_at','timestamptz',false)
), target as (
  select distinct relation, to_regclass(format('public.%I', relation)) as oid from rules
)
select t.relation, '' as column_name, 'table absent, migration would create it' as finding
from target t where t.oid is null
union all
select t.relation, '', 'table shape unsupported'
from target t join pg_class c on c.oid = t.oid
where c.relkind <> 'r' or c.relispartition or exists (select 1 from pg_inherits i where t.oid in (i.inhrelid,i.inhparent))
union all
select t.relation, 'id', 'non-deferrable validated primary key on id required'
from target t where t.oid is not null and not exists (
  select 1 from pg_constraint con join pg_attribute a on a.attrelid = t.oid and a.attname = 'id'
  where con.conrelid = t.oid and con.contype = 'p' and con.conkey = array[a.attnum]
    and con.convalidated and not con.condeferrable
)
union all
select t.relation, r.column_name, case
  when a.attnum is null and r.allow_missing then 'column absent, migration would add it'
  else 'required column missing, generated, or incompatible with type ' || r.type_name end
from target t join rules r using (relation)
left join pg_attribute a on a.attrelid = t.oid and a.attname = r.column_name and not a.attisdropped
where t.oid is not null and (a.attnum is null or a.attidentity <> '' or a.attgenerated <> ''
   or (a.atttypid <> r.type_name::regtype and not (r.column_name = 'file_size' and a.atttypid = 'integer'::regtype)))
union all
select t.relation, a.attname, 'unknown required column without a default'
from target t join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
join pg_type ty on ty.oid = a.atttypid
where (a.attnotnull or ty.typnotnull) and not a.atthasdef and ty.typdefaultbin is null
  and a.attidentity = '' and a.attgenerated = ''
  and not exists (select 1 from rules r where r.relation = t.relation and r.column_name = a.attname)
union all
select t.relation, a.attname, 'Phase 3 column already exists, reconcile migration history'
from target t join pg_attribute a on a.attrelid = t.oid and not a.attisdropped
where t.relation = 'documents' and a.attname in ('storage_state', 'content_sha256', 'upload_touched_at')
order by relation, column_name, finding;

with intended(source_table, source_names, target_table, target_names, delete_action) as (values
  ('public.profiles', array['id'], 'auth.users', array['id'], 'c'),
  ('public.documents', array['user_id'], 'auth.users', array['id'], 'r'),
  ('public.conversations', array['document_id','user_id'], 'public.documents', array['id','user_id'], 'c'),
  ('public.messages', array['conversation_id'], 'public.conversations', array['id'], 'c')
), keys as (
  select i.*, to_regclass(i.source_table) as source_oid, to_regclass(i.target_table) as target_oid,
         array(select a.attnum from unnest(i.source_names) with ordinality k(name, ord)
               join pg_attribute a on a.attrelid = to_regclass(i.source_table) and a.attname = k.name and not a.attisdropped
               order by k.ord) as source_keys,
         array(select a.attnum from unnest(i.target_names) with ordinality k(name, ord)
               join pg_attribute a on a.attrelid = to_regclass(i.target_table) and a.attname = k.name and not a.attisdropped
               order by k.ord) as target_keys
  from intended i
)
select k.source_table, k.source_names, k.target_table, k.target_names, c.conname,
       case when c.oid is null then 'migration would add the expected foreign key'
            when c.conkey <> k.source_keys or c.confrelid is distinct from k.target_oid or c.confkey <> k.target_keys
              then 'overlapping incompatible foreign key requires review'
            when c.confdeltype::text <> k.delete_action then 'recognized foreign key would change delete action'
            else 'recognized foreign key would be rebuilt and validated' end as finding
from keys k left join pg_constraint c on c.conrelid = k.source_oid and c.contype = 'f' and c.conkey && k.source_keys
order by k.source_table, c.conname;

\echo Documents bucket, version history, and migration-owned objects
select to_regclass('storage.buckets') is not null as has_storage_buckets \gset
\if :has_storage_buckets
select id, name, public, file_size_limit, allowed_mime_types,
       case when public is distinct from false then 'blocked: existing bucket must be private'
            when file_size_limit < 10485760 then 'review: bucket limit is below the app cap'
            when allowed_mime_types is not null and not ('application/pdf' = any(allowed_mime_types))
              then 'review: existing MIME rules may reject PDFs' else 'retain current bucket settings' end as finding
from storage.buckets where id = 'documents';
\else
\echo storage.buckets is missing.
\endif

select to_regclass('supabase_migrations.schema_migrations') is not null as has_migration_history \gset
\if :has_migration_history
select version, version in ('20261224000100', '20261224000200', '20261224000300') as phase3_version_needs_reconciliation
from supabase_migrations.schema_migrations where version ~ '^[0-9]+$' order by version;
\else
\echo No CLI migration history table is visible in this snapshot.
\endif

select 'relation' as kind, c.relname as migration_owned_name from pg_class c join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public' and c.relname like 'documind\_%' escape '\'
union all
select 'function', p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public' and p.proname like 'documind\_%' escape '\'
order by kind, migration_owned_name;

rollback;
