-- Data API Exposed schemas confirmed for the hosted DocuMind development project.
-- This catalog-only query reports candidates for review without reading table rows or calling user routines.
with
exposed_schemas(schema_name) as (values ('graphql_public'), ('public')),
browser_roles(role_name) as (values ('anon'), ('authenticated')),
accessible_schemas as (
  select n.oid, n.nspname, r.role_name
  from exposed_schemas e
  join pg_catalog.pg_namespace n on n.nspname = e.schema_name
  cross join browser_roles r
  where pg_catalog.has_schema_privilege(r.role_name, n.oid, 'USAGE')
),
view_access as (
  select n.nspname as schema_name, c.relname as view_name, n.role_name,
         c.relkind = 'm' as materialized,
         coalesce((select opts.option_value::boolean from pg_catalog.pg_options_to_table(c.reloptions) opts
                   where opts.option_name = 'security_invoker'), false) as security_invoker,
         pg_catalog.has_any_column_privilege(n.role_name, c.oid, 'SELECT') as can_select,
         pg_catalog.has_any_column_privilege(n.role_name, c.oid, 'INSERT') as can_insert,
         pg_catalog.has_any_column_privilege(n.role_name, c.oid, 'UPDATE') as can_update,
         pg_catalog.has_table_privilege(n.role_name, c.oid, 'DELETE') as can_delete
  from accessible_schemas n
  join pg_catalog.pg_class c on c.relnamespace = n.oid and c.relkind in ('v', 'm')
),
rpc_access as (
  select n.nspname as schema_name, p.proname as function_name, n.role_name,
         pg_catalog.pg_get_function_identity_arguments(p.oid) as identity_arguments,
         p.prosecdef as security_definer,
         case p.provolatile when 'i' then 'immutable' when 's' then 'stable' else 'volatile' end as volatility
  from accessible_schemas n
  join pg_catalog.pg_proc p on p.pronamespace = n.oid and p.prokind = 'f'
  where p.prorettype not in ('pg_catalog.trigger'::regtype, 'pg_catalog.event_trigger'::regtype)
    and pg_catalog.has_function_privilege(n.role_name, p.oid, 'EXECUTE')
),
publications as (
  select p.pubname as publication, t.schemaname as schema_name, t.tablename as table_name,
         p.puballtables as all_tables, p.pubinsert as publishes_insert, p.pubupdate as publishes_update,
         p.pubdelete as publishes_delete, t.attnames as published_columns, t.rowfilter is not null as has_row_filter
  from pg_catalog.pg_publication p
  join pg_catalog.pg_publication_tables t on t.pubname = p.pubname
  where p.pubname = 'supabase_realtime'
     or (t.schemaname = 'public' and t.tablename in (
       'profiles', 'documents', 'conversations', 'messages', 'documind_upload_keys', 'documind_upload_windows'
     ))
     or (t.schemaname = 'auth' and t.tablename = 'users')
     or (t.schemaname = 'storage' and t.tablename in ('objects', 'buckets'))
)
select pg_catalog.jsonb_build_object(
  'schemas_checked', (select pg_catalog.jsonb_agg(schema_name order by schema_name) from exposed_schemas),
  'missing_schemas', coalesce((select pg_catalog.jsonb_agg(e.schema_name order by e.schema_name)
    from exposed_schemas e where not exists (select 1 from pg_catalog.pg_namespace n where n.nspname = e.schema_name)), '[]'::jsonb),
  'browser_accessible_views', coalesce((select pg_catalog.jsonb_agg(to_jsonb(v) order by schema_name, view_name, role_name)
    from view_access v where can_select or can_insert or can_update or can_delete), '[]'::jsonb),
  'browser_executable_rpc_candidates', coalesce((select pg_catalog.jsonb_agg(to_jsonb(f)
    order by schema_name, function_name, identity_arguments, role_name) from rpc_access f), '[]'::jsonb),
  'supabase_realtime_publication_exists', exists (select 1 from pg_catalog.pg_publication where pubname = 'supabase_realtime'),
  'relevant_publication_membership', coalesce((select pg_catalog.jsonb_agg(to_jsonb(t)
    order by publication, schema_name, table_name) from publications t), '[]'::jsonb)
) as phase3_access_report;
