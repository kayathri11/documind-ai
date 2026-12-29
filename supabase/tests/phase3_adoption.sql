-- Verify disposable PostgreSQL only, with -v rolled_back=true or -v rolled_back=false.
\set ON_ERROR_STOP on
begin;
create temporary table adoption_results (name text not null);
grant insert on adoption_results to anon, authenticated;

create function pg_temp.adoption_check(label text, passed boolean) returns void
language plpgsql as $$
begin
  if passed is distinct from true then raise exception 'Assertion failed: %', label; end if;
  insert into adoption_results values (label);
end;
$$;

select pg_temp.adoption_check('legacy profiles preserved',
  (select array_agg(full_name order by id) from public.profiles) = array['Preserve profile A', 'Preserve profile B']
  and (select max(updated_at) from public.profiles) = '2026-01-11');
select pg_temp.adoption_check('legacy users preserved',
  (select count(*) from auth.users where id in ('10000000-0000-4000-a000-000000000001', '10000000-0000-4000-a000-000000000002')) = 2);
select pg_temp.adoption_check('legacy documents retained with processing status and canonical path',
  (select count(*) from public.documents where file_path = user_id::text || '/' || id::text || '/document.pdf') = 2
  and (select array_agg(status order by id) from public.documents) = array['completed','pending']);
select pg_temp.adoption_check('legacy conversations retained with titles',
  (select array_agg(title order by id) from public.conversations) = array['Preserve title A','Preserve title B']);
select pg_temp.adoption_check('legacy messages retained with content, roles and timestamp',
  (select array_agg(content order by id) from public.messages) =
    array['Preserve fixture question','Preserve fixture answer','Preserve isolated question']
  and (select array_agg(role order by id) from public.messages) = array['user','assistant','user']
  and (select max(created_at) from public.messages) = '2026-01-09');
select pg_temp.adoption_check('existing private bucket settings preserved', exists (
  select 1 from storage.buckets where id = 'documents' and not public and file_size_limit = 10485760
    and allowed_mime_types = array['application/pdf']
));
select pg_temp.adoption_check('both legacy object entries preserved',
  (select count(*) from storage.objects where bucket_id = 'documents') = 2);
select pg_temp.adoption_check('legacy permissive policy retained', exists (
  select 1 from pg_policies where schemaname = 'public' and tablename = 'documents' and policyname = 'Users can update their own documents'
));
select pg_temp.adoption_check('legacy signup trigger remains enabled', exists (
  select 1 from pg_trigger where tgrelid = 'auth.users'::regclass and tgname = 'on_auth_user_created' and tgenabled = 'O'
));

\if :rolled_back
  select pg_temp.adoption_check('conversation owner addition and backfill rolled back', not exists (
    select 1 from pg_attribute where attrelid = 'public.conversations'::regclass and attname = 'user_id' and not attisdropped
  ));
  select pg_temp.adoption_check('original simple document FK restored', exists (
    select 1 from pg_constraint where conrelid = 'public.conversations'::regclass and conname = 'conversations_document_id_fkey'
  ));
  select pg_temp.adoption_check('original account delete cascade restored', exists (
    select 1 from pg_constraint where conrelid = 'public.documents'::regclass and conname = 'documents_user_id_fkey' and confdeltype = 'c'
  ));
  select pg_temp.adoption_check('original broad grants restored',
    has_table_privilege('authenticated', 'public.documents', 'UPDATE')
    and has_table_privilege('anon', 'public.documents', 'TRUNCATE'));
  select pg_temp.adoption_check('new grants, policies and upload tables rolled back',
    to_regclass('public.documind_upload_windows') is null and not exists (
      select 1 from pg_policies where schemaname = 'public' and policyname = 'documind_owner_read'
    ));
\else
  select pg_temp.adoption_check('conversation ownership backfilled from document owners without changing IDs', (
    select count(*) from public.conversations c join public.documents d on c.document_id = d.id and c.user_id = d.user_id
  ) = 2);
  select pg_temp.adoption_check('legacy single-column FK replaced by validated composite CASCADE',
    not exists (select 1 from pg_constraint where conrelid = 'public.conversations'::regclass and conname = 'conversations_document_id_fkey')
    and exists (select 1 from pg_constraint where conrelid = 'public.conversations'::regclass
      and conname = 'documind_conversations_document_owner_fk' and convalidated and confdeltype = 'c'));
  select pg_temp.adoption_check('user deletion is restricted while a document remains', exists (
    select 1 from pg_constraint where conrelid = 'public.documents'::regclass and conname = 'documind_documents_owner_fk'
      and convalidated and confdeltype = 'r'
  ));
  select pg_temp.adoption_check('legacy grants replaced with explicit scoped access',
    not has_table_privilege('anon', 'public.documents', 'SELECT,INSERT,UPDATE,DELETE')
    and not has_any_column_privilege('authenticated', 'public.documents', 'INSERT,UPDATE')
    and has_column_privilege('authenticated', 'public.documents', 'id', 'SELECT')
    and not has_column_privilege('authenticated', 'public.documents', 'content_sha256', 'SELECT'));

  do $$
  begin
    begin
      delete from auth.users where id = '10000000-0000-4000-a000-000000000001';
      raise exception 'Fixture owner unexpectedly deleted';
    exception when foreign_key_violation then
      perform pg_temp.adoption_check('account delete rejected with its document still present', true);
    end;
    begin
      insert into public.conversations (document_id, user_id)
      values ('10000000-0000-4000-a000-000000000003','10000000-0000-4000-a000-000000000002');
      raise exception 'Wrong conversation owner unexpectedly inserted';
    exception when foreign_key_violation then
      perform pg_temp.adoption_check('composite FK rejects a cross-owner conversation', true);
    end;
  end;
  $$;

  set local role authenticated;
  select set_config('request.jwt.claim.sub', '10000000-0000-4000-a000-000000000001', true);
  select pg_temp.adoption_check('legacy permissive policies are constrained to the authenticated owner',
    (select count(id) from public.documents where id in (
      '10000000-0000-4000-a000-000000000003','10000000-0000-4000-a000-000000000004')) = 1
    and (select count(id) from public.conversations where id in (
      '10000000-0000-4000-a000-000000000005','10000000-0000-4000-a000-000000000006')) = 1
    and (select count(id) from public.messages where id = '10000000-0000-4000-a000-000000000009') = 0
    and not exists (select 1 from storage.objects where bucket_id = 'documents')
  );
  reset role;

  select pg_temp.adoption_check('legacy unique and CHECK constraints remain validated', (
    select count(*) from pg_constraint where convalidated and (
      (conrelid = 'public.documents'::regclass and conname in (
        'documents_file_path_key', 'documents_file_size_check', 'documents_status_check'))
      or (conrelid = 'public.messages'::regclass and conname in ('messages_content_check', 'messages_role_check'))
    )
  ) = 5);
  -- Exercise existing cascades on a synthetic legacy document. The outer transaction rolls this back.
  delete from public.documents where id = '10000000-0000-4000-a000-000000000003';
  select pg_temp.adoption_check('deleting a legacy document cascades only through its own conversation and messages',
    (select array_agg(id order by id) from public.conversations) = array['10000000-0000-4000-a000-000000000006'::uuid]
    and (select array_agg(id order by id) from public.messages) = array['10000000-0000-4000-a000-000000000009'::uuid]
    and (select count(*) from storage.objects where bucket_id = 'documents') = 2
  );
\endif

select count(*) as adoption_assertions_passed from adoption_results;
rollback;
