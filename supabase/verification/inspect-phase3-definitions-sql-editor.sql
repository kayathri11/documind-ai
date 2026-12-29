-- Paste this single SELECT into the Supabase SQL Editor and run it as the catalog inspection role.
-- It reads only system catalogs. Keep the output private and redact sensitive literals before sharing.
with
targets(schema_name, table_name) as (
  values ('public', 'profiles'), ('public', 'documents'), ('public', 'conversations'),
         ('public', 'messages'), ('storage', 'buckets'), ('storage', 'objects'), ('auth', 'users')
),
relations as (
  select t.*, pg_catalog.format('%I.%I', t.schema_name, t.table_name) as relation, c.oid
  from targets t
  left join pg_catalog.pg_namespace n on n.nspname = t.schema_name
  left join pg_catalog.pg_class c on c.relnamespace = n.oid and c.relname = t.table_name
),
policies as (
  select r.relation, p.polname as policy_name, p.polpermissive as permissive,
         case p.polcmd when 'r' then 'SELECT' when 'a' then 'INSERT' when 'w' then 'UPDATE'
                       when 'd' then 'DELETE' when '*' then 'ALL' end as command,
         array(
           select case when pr.role_oid = 0 then 'PUBLIC'
                       when role.rolname in ('anon', 'authenticated', 'service_role', 'authenticator',
                                             'postgres', 'supabase_admin', 'supabase_auth_admin',
                                             'supabase_storage_admin') then role.rolname::text
                       else 'custom_role_oid:' || pr.role_oid::text end
           from unnest(p.polroles) as pr(role_oid)
           left join pg_catalog.pg_roles role on role.oid = pr.role_oid
           order by pr.role_oid
         ) as roles,
         pg_catalog.pg_get_expr(p.polqual, p.polrelid) as using_expression,
         pg_catalog.pg_get_expr(p.polwithcheck, p.polrelid) as with_check_expression
  from relations r
  join pg_catalog.pg_policy p on p.polrelid = r.oid
  where r.schema_name in ('public', 'storage')
),
checks as (
  select r.relation, con.conname as constraint_name, con.convalidated as validated,
         pg_catalog.pg_get_expr(con.conbin, con.conrelid) as check_expression,
         pg_catalog.pg_get_constraintdef(con.oid) as definition
  from relations r
  join pg_catalog.pg_constraint con on con.conrelid = r.oid and con.contype = 'c'
  where r.schema_name = 'public'
),
column_defaults as (
  select r.relation, a.attnum as ordinal_position, a.attname as column_name,
         case when a.attgenerated <> '' then 'generated expression' else 'default' end as kind,
         pg_catalog.pg_get_expr(d.adbin, d.adrelid) as expression
  from relations r
  join pg_catalog.pg_attrdef d on d.adrelid = r.oid
  join pg_catalog.pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum and not a.attisdropped
  where r.schema_name = 'public'
),
signup_triggers as (
  select t.tgname as trigger_name, t.tgenabled as enabled_mode,
         pg_catalog.pg_get_triggerdef(t.oid) as trigger_definition,
         pg_catalog.format('%I.%I', ns.nspname, p.proname) as function_name,
         p.prosecdef as security_definer,
         case when owner.rolname in ('postgres', 'supabase_admin', 'supabase_auth_admin')
              then owner.rolname::text else 'role_oid:' || p.proowner::text end as function_owner,
         pg_catalog.pg_get_functiondef(p.oid) as function_definition
  from relations r
  join pg_catalog.pg_trigger t on t.tgrelid = r.oid and not t.tgisinternal and (t.tgtype & 4) <> 0
  join pg_catalog.pg_proc p on p.oid = t.tgfoid
  join pg_catalog.pg_namespace ns on ns.oid = p.pronamespace
  left join pg_catalog.pg_roles owner on owner.oid = p.proowner
  where r.schema_name = 'auth' and r.table_name = 'users'
)
select pg_catalog.jsonb_build_object(
  'target_migration', '20261224000300',
  'relations', (select pg_catalog.jsonb_object_agg(relation, oid is not null) from relations),
  'policies', coalesce((select pg_catalog.jsonb_agg(to_jsonb(p) order by relation, policy_name) from policies p), '[]'::jsonb),
  'checks', coalesce((select pg_catalog.jsonb_agg(to_jsonb(c) order by relation, constraint_name) from checks c), '[]'::jsonb),
  'column_defaults', coalesce((select pg_catalog.jsonb_agg(to_jsonb(d) order by relation, ordinal_position)
                              from column_defaults d), '[]'::jsonb),
  'signup_triggers', coalesce((select pg_catalog.jsonb_agg(to_jsonb(t) order by trigger_name) from signup_triggers t), '[]'::jsonb)
) as phase3_definition_report;
