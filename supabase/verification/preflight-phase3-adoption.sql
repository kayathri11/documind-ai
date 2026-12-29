-- Read-only Supabase SQL Editor preflight for the reported legacy schema.
-- Run as the authorized database role used for catalog inspection, before migration.
-- Only aggregate counts and schema metadata are returned.
with
read_scope as (
  select coalesce(array_agg(relation order by relation) filter (
    where pg_catalog.row_security_active(relation::regclass)
  ), array[]::text[]) as relations_filtered_by_rls
  from unnest(array['auth.users','public.profiles','public.documents','public.conversations',
                    'public.messages','storage.objects']) as t(relation)
),
users_and_profiles as (
  select
    (select count(*) from auth.users) as users,
    count(*) as profiles,
    count(*) filter (where u.id is null) as profiles_without_user,
    count(*) filter (where p.created_at is null) as profiles_without_created_at
  from public.profiles p left join auth.users u on u.id = p.id
),
document_checks as (
  select
    count(*) as documents,
    count(*) filter (where u.id is null) as documents_without_owner,
    count(*) filter (where d.file_name is null or char_length(d.file_name) not between 1 and 255) as invalid_file_names,
    count(*) filter (where d.file_size is null or d.file_size not between 1 and 10485760) as invalid_file_sizes,
    count(*) filter (where d.status is null or d.status not in ('pending','processing','completed','failed')) as invalid_statuses,
    count(*) filter (where d.created_at is null) as documents_without_created_at,
    count(*) filter (where d.file_path is null or d.file_path is distinct from
      d.user_id::text || '/' || d.id::text || '/document.pdf') as noncanonical_storage_paths
  from public.documents d left join auth.users u on u.id = d.user_id
),
conversation_checks as (
  select
    count(*) as conversations,
    count(*) filter (where d.id is null or d.user_id is null) as conversations_without_owned_document,
    count(*) filter (where owner.recorded_owner is null) as conversation_owners_to_backfill,
    count(*) filter (where owner.recorded_owner is not null
      and owner.recorded_owner is distinct from d.user_id::text) as conflicting_conversation_owners,
    count(*) filter (where c.title is not null and char_length(c.title) not between 1 and 255) as invalid_titles,
    count(*) filter (where c.created_at is null) as conversations_without_created_at
  from public.conversations c left join public.documents d on d.id = c.document_id
  cross join lateral (select to_jsonb(c)->>'user_id' as recorded_owner) owner
),
message_checks as (
  select
    count(*) as messages,
    count(*) filter (where c.id is null) as messages_without_conversation,
    count(*) filter (where m.role is null or m.role not in ('user','assistant')) as invalid_roles,
    count(*) filter (where m.content is null or char_length(btrim(m.content)) < 1
      or char_length(m.content) > 32000) as invalid_content_lengths,
    count(*) filter (where m.created_at is null) as messages_without_created_at
  from public.messages m left join public.conversations c on c.id = m.conversation_id
),
storage_checks as (
  select
    (select count(*) from public.documents d where not exists (
      select 1 from storage.objects o where o.bucket_id = 'documents' and o.name = d.file_path
    )) as documents_without_storage_metadata,
    (select count(*) from storage.objects o where o.bucket_id = 'documents' and not exists (
      select 1 from public.documents d where d.file_path = o.name
    )) as objects_without_document_metadata
),
conversations_update_triggers as (
  select count(*) as enabled_update_triggers
  from pg_catalog.pg_trigger
  where tgrelid = 'public.conversations'::regclass and not tgisinternal
    and tgenabled in ('O','A') and (tgtype & 16) <> 0
),
managed_tables(relation, allowed_columns) as (values
  ('public.profiles'::regclass, array['id','full_name']),
  ('public.documents'::regclass, array['id','user_id','file_name','file_path','file_size','status','created_at','storage_state']),
  ('public.conversations'::regclass, array['id','document_id','user_id','title','created_at']),
  ('public.messages'::regclass, array['id','conversation_id','role','content','created_at'])
),
legacy_grants as (
  select t.relation, null::text as column_name, g.grantee, g.privilege_type, t.allowed_columns
  from managed_tables t join pg_catalog.pg_class c on c.oid = t.relation
  cross join lateral pg_catalog.aclexplode(c.relacl) g
  union all
  select t.relation, a.attname::text, g.grantee, g.privilege_type, t.allowed_columns
  from managed_tables t join pg_catalog.pg_attribute a on a.attrelid = t.relation and a.attnum > 0 and not a.attisdropped
  cross join lateral pg_catalog.aclexplode(a.attacl) g
),
inherited_browser_grants as (
  select g.relation::text as relation, g.column_name, role.role_name as browser_role,
         g.grantee as inherited_role_oid, g.privilege_type
  from legacy_grants g
  cross join (values ('anon'),('authenticated')) role(role_name)
  where g.grantee not in ('anon'::regrole::oid, 'authenticated'::regrole::oid, 'service_role'::regrole::oid, 0)
    and pg_catalog.pg_has_role(role.role_name, nullif(g.grantee, 0), 'USAGE')
    and (g.privilege_type <> 'SELECT' or role.role_name = 'anon'
         or g.column_name is null or not (g.column_name = any(g.allowed_columns)))
),
auth_signup_triggers as (
  select t.tgname as trigger_name, p.proname as function_name, p.prosecdef as security_definer,
         (t.tgname::text collate "C") > 'zz_documind_create_profile' as runs_after_phase3_profile_trigger
  from pg_catalog.pg_trigger t join pg_catalog.pg_proc p on p.oid = t.tgfoid
  where t.tgrelid = 'auth.users'::regclass and not t.tgisinternal and t.tgenabled in ('O','A')
    and (t.tgtype & 1) <> 0 and (t.tgtype & 4) <> 0 and (t.tgtype & (2 | 64)) = 0
)
select jsonb_build_object(
  'target_migration', '20261224000300',
  'relations_filtered_by_rls', read_scope.relations_filtered_by_rls,
  'counts_reliable_for_full_tables', cardinality(read_scope.relations_filtered_by_rls) = 0,
  'profiles_and_users', to_jsonb(users_and_profiles),
  'documents', to_jsonb(document_checks),
  'conversations', to_jsonb(conversation_checks),
  'messages', to_jsonb(message_checks),
  'storage_inventory_for_review', to_jsonb(storage_checks),
  'enabled_conversation_update_triggers', conversations_update_triggers.enabled_update_triggers,
  'inherited_browser_grants_for_review', coalesce(
    (select jsonb_agg(to_jsonb(g) order by relation, column_name, browser_role, inherited_role_oid, privilege_type)
     from inherited_browser_grants g), '[]'::jsonb
  ),
  'existing_auth_signup_triggers', coalesce(
    (select jsonb_agg(to_jsonb(t) order by trigger_name) from auth_signup_triggers t), '[]'::jsonb
  )
) as adoption_preflight
from read_scope cross join users_and_profiles cross join document_checks cross join conversation_checks
cross join message_checks cross join storage_checks cross join conversations_update_triggers;
