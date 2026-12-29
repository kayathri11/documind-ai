-- Run with psql -v ON_ERROR_STOP=1 against a disposable Supabase database.
begin;

create temporary table phase3_results (name text not null);
grant insert on phase3_results to anon, authenticated, service_role;

create function pg_temp.check_result(label text, passed boolean) returns void
language plpgsql as $$
begin
  if passed is distinct from true then raise exception 'Assertion failed: %', label; end if;
  insert into phase3_results values (label);
end;
$$;

create function pg_temp.expect_error(label text, statement text, expected_state text) returns void
language plpgsql as $$
begin
  begin
    execute statement;
  exception when others then
    if sqlstate <> expected_state then raise; end if;
    perform pg_temp.check_result(label, true);
    return;
  end;
  raise exception 'Statement unexpectedly succeeded: %', label;
end;
$$;

insert into auth.users (id, raw_user_meta_data) values
  ('00000000-0000-4000-a000-000000000001', '{"full_name":"Owner"}'),
  ('00000000-0000-4000-a000-000000000002', '{"full_name":"Other"}');

insert into public.documents (id, user_id, file_name, file_path, file_size, storage_state, upload_touched_at, content_sha256) values
  ('00000000-0000-4000-a000-000000000003', '00000000-0000-4000-a000-000000000001', 'owner.pdf',
    '00000000-0000-4000-a000-000000000001/00000000-0000-4000-a000-000000000003/document.pdf', 15, 'ready', null, null),
  ('00000000-0000-4000-a000-000000000004', '00000000-0000-4000-a000-000000000002', 'other.pdf',
    '00000000-0000-4000-a000-000000000002/00000000-0000-4000-a000-000000000004/document.pdf', 15, 'ready', null, null),
  ('00000000-0000-4000-a000-000000000005', '00000000-0000-4000-a000-000000000001', 'pending.pdf',
    '00000000-0000-4000-a000-000000000001/00000000-0000-4000-a000-000000000005/document.pdf', 15, 'uploading',
    now(), repeat('a', 64));

insert into public.conversations (id, document_id, user_id) values
  ('00000000-0000-4000-a000-000000000007', '00000000-0000-4000-a000-000000000003', '00000000-0000-4000-a000-000000000001');
insert into public.messages (conversation_id, role, content) values
  ('00000000-0000-4000-a000-000000000007', 'assistant', 'Disposable answer');

-- Synthetic metadata exercises SQL policies only. The Storage API and bytes are not involved.
insert into storage.buckets (id, name, public) values ('phase3-control', 'phase3-control', false);
insert into storage.objects (bucket_id, name) values ('documents', 'synthetic/private'), ('phase3-control', 'synthetic/control');

select pg_temp.check_result('fresh bucket is private and PDF-limited', exists (
  select 1 from storage.buckets where id = 'documents' and public is false
    and file_size_limit = 10485760 and allowed_mime_types = array['application/pdf']
));
select pg_temp.expect_error('canonical path constraint', $$update public.documents set file_path = 'other/path.pdf'$$, '23514');
select pg_temp.expect_error('size constraint', $$update public.documents set file_size = 0$$, '23514');
select pg_temp.expect_error('processing state constraint', $$update public.documents set status = 'invented'$$, '23514');
select pg_temp.expect_error('upload state constraint', $$update public.documents set storage_state = 'invented'$$, '23514');
select pg_temp.expect_error('upload state requires a complete identity', $$update public.documents set content_sha256 = null where storage_state = 'uploading'$$, '23514');
select pg_temp.expect_error('unique upload identity per owner', $$
  update public.documents set file_name = 'pending.pdf', upload_touched_at = now(), content_sha256 = repeat('a', 64)
  where id = '00000000-0000-4000-a000-000000000003'
$$, '23505');
select pg_temp.expect_error('conversation cannot claim another owner document', $$
  insert into public.conversations (document_id, user_id)
  values ('00000000-0000-4000-a000-000000000003', '00000000-0000-4000-a000-000000000002')
$$, '23503');
select pg_temp.expect_error('message role constraint', $$update public.messages set role = 'admin'$$, '23514');
select pg_temp.expect_error('message content constraint', $$update public.messages set content = '   '$$, '23514');

-- Simulate broad legacy policies, plus an unrelated private bucket allowed to both client roles.
create policy phase3_legacy_documents on public.documents for all to anon, authenticated using (true) with check (true);
create policy phase3_legacy_storage on storage.objects for all to anon, authenticated using (true) with check (true);
create policy phase3_legacy_buckets on storage.buckets for all to anon, authenticated using (true) with check (true);
grant usage on schema storage to anon, authenticated;
grant select, insert, update, delete on storage.objects to anon, authenticated;
grant select, update on storage.buckets to anon, authenticated;

set local role anon;
select pg_temp.expect_error('anonymous cannot select document rows', $$select id from public.documents$$, '42501');
select pg_temp.expect_error('anonymous cannot select profiles', $$select id from public.profiles$$, '42501');
select pg_temp.check_result('anonymous cannot read document objects through legacy allow policy', not exists (
  select 1 from storage.objects where bucket_id = 'documents'
));
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000001', true);
select pg_temp.check_result('signup trigger provisions the owner profile', (select array_agg(full_name) from public.profiles) = array['Owner']);
select pg_temp.check_result('owner reads own ready document and unfinished upload, even with a legacy allow policy',
  (select array_agg(file_name order by file_name) from public.documents) = array['owner.pdf', 'pending.pdf']);
select pg_temp.check_result('owner sees own conversation and message',
  (select count(id) from public.conversations) = 1 and (select count(id) from public.messages) = 1);
select pg_temp.expect_error('client cannot read internal upload digest', $$select content_sha256 from public.documents$$, '42501');
select pg_temp.expect_error('client cannot directly create documents', $$insert into public.documents (file_name) values ('direct.pdf')$$, '42501');
select pg_temp.expect_error('client cannot directly modify processing status', $$update public.documents set status = 'completed'$$, '42501');
select pg_temp.expect_error('client cannot directly modify document metadata', $$update public.documents set file_path = 'changed'$$, '42501');
select pg_temp.expect_error('client cannot directly delete document rows', $$delete from public.documents$$, '42501');
select pg_temp.expect_error('client cannot call the upload limiter', $$
  select public.documind_take_upload_attempt('00000000-0000-4000-a000-000000000001', 2, 900)
$$, '42501');
select pg_temp.expect_error('client cannot call the upload reservation RPC', $$
  select public.documind_reserve_upload('00000000-0000-4000-a000-000000000001', null, 'pdf.pdf', 7, repeat('b', 64), 100)
$$, '42501');
select pg_temp.expect_error('client cannot call the deletion RPC', $$
  select public.documind_begin_document_delete('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000003')
$$, '42501');
select pg_temp.expect_error('client cannot insert an assistant message', $$
  insert into public.messages (conversation_id, role, content)
  values ('00000000-0000-4000-a000-000000000007', 'assistant', 'Forged')
$$, '42501');
select pg_temp.check_result('authenticated browser cannot read document objects', not exists (
  select 1 from storage.objects where bucket_id = 'documents'
));
select pg_temp.check_result('document bucket restrictions do not affect another bucket', exists (
  select 1 from storage.objects where bucket_id = 'phase3-control'
));
select pg_temp.expect_error('browser cannot insert directly in document storage', $$
  insert into storage.objects (bucket_id, name) values ('documents', 'synthetic/forged')
$$, '42501');
do $$
declare
  removed bigint;
begin
  delete from storage.objects where bucket_id = 'documents';
  get diagnostics removed = row_count;
  perform pg_temp.check_result('browser cannot delete document objects', removed = 0);
exception when others then
  -- Current Supabase Storage can reject this statement before RLS filters rows.
  if sqlerrm <> 'Direct deletion from storage tables is not allowed. Use the Storage API instead.' then
    raise;
  end if;
  perform pg_temp.check_result('browser cannot delete document objects', true);
end;
$$;
with affected as (update storage.buckets set public = true where id = 'documents' returning id)
select pg_temp.check_result('browser cannot change document bucket privacy', (select count(*) from affected) = 0);
select pg_temp.check_result('another bucket remains accessible through its policies', exists (
  select 1 from storage.buckets where id = 'phase3-control'
));

select set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000002', true);
select pg_temp.check_result('second user only sees own documents and profile',
  (select array_agg(file_name) from public.documents) = array['other.pdf'] and
  (select array_agg(full_name) from public.profiles) = array['Other']);
select pg_temp.check_result('second user cannot see first user conversations or messages',
  (select count(id) from public.conversations) = 0 and (select count(id) from public.messages) = 0);
reset role;

grant update (status) on public.documents to authenticated;
set local role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-4000-a000-000000000001', true);
with affected as (update public.documents set status = 'completed' returning id)
select pg_temp.check_result('restrictive write policy blocks legacy allow even with a grant', (select count(*) from affected) = 0);
reset role;

set local role service_role;
select pg_temp.check_result('first upload admission takes an account slot',
  public.documind_take_upload_attempt('00000000-0000-4000-a000-000000000001', 1, 900) = 0);
select pg_temp.check_result('account rate limit returns the remaining window',
  public.documind_take_upload_attempt('00000000-0000-4000-a000-000000000001', 1, 900) between 1 and 900);
select pg_temp.check_result('a separate account has its own admission window',
  public.documind_take_upload_attempt('00000000-0000-4000-a000-000000000002', 1, 900) = 0);
select pg_temp.check_result('quota counts both ready and unfinished rows',
  public.documind_reserve_upload('00000000-0000-4000-a000-000000000001', null, 'new.pdf', 1, repeat('b', 64), 30)->>'outcome' = 'quota');
select pg_temp.check_result('same bytes are recoverable without the original key even at the quota',
  public.documind_reserve_upload('00000000-0000-4000-a000-000000000001', null, 'pending.pdf', 15, repeat('a', 64), 30)
    #>> '{document,id}' = '00000000-0000-4000-a000-000000000005');
select pg_temp.check_result('replacement retry key binds to existing reservation',
  public.documind_reserve_upload('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000006',
    'pending.pdf', 15, repeat('a', 64), 30) #>> '{document,id}' = '00000000-0000-4000-a000-000000000005');
select pg_temp.check_result('a bound key cannot reserve different bytes',
  public.documind_reserve_upload('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000006',
    'pending.pdf', 15, repeat('b', 64), 30)->>'outcome' = 'conflict');
select pg_temp.check_result('another user cannot mark the unfinished upload',
  public.documind_begin_document_delete('00000000-0000-4000-a000-000000000002', '00000000-0000-4000-a000-000000000005') = 'missing');
select pg_temp.check_result('a recent upload cannot be discarded',
  public.documind_begin_document_delete('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000005') = 'busy');
reset role;
update public.documents set upload_touched_at = now() - interval '16 minutes' where id = '00000000-0000-4000-a000-000000000005';
set local role service_role;
select pg_temp.check_result('an owner can explicitly mark an abandoned upload',
  public.documind_begin_document_delete('00000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000005') = 'deleting');
delete from public.documents where id = '00000000-0000-4000-a000-000000000005' and storage_state = 'deleting';
select pg_temp.check_result('a completed discard frees quota',
  public.documind_reserve_upload('00000000-0000-4000-a000-000000000001', null, 'new.pdf', 1, repeat('b', 64), 30)->>'outcome' = 'reserved');
delete from public.documents where user_id = '00000000-0000-4000-a000-000000000001' and file_name = 'new.pdf';
update public.documents set storage_state = 'deleting' where id = '00000000-0000-4000-a000-000000000003';
select pg_temp.expect_error('service role document grant does not allow processing-status updates',
  $$update public.documents set status = 'completed'$$, '42501');
reset role;

set local role authenticated;
select pg_temp.check_result('deletion is visible to owner for retry', (select array_agg(storage_state) from public.documents) = array['deleting']);
select pg_temp.check_result('deleting document hides its conversations and messages',
  (select count(id) from public.conversations) = 0 and (select count(id) from public.messages) = 0);
reset role;

set local role service_role;
delete from public.documents where id = '00000000-0000-4000-a000-000000000003' and storage_state = 'deleting';
reset role;
select pg_temp.check_result('document deletion cascades to conversation and messages',
  (select count(*) from public.conversations where id = '00000000-0000-4000-a000-000000000007') = 0 and
  (select count(*) from public.messages where conversation_id = '00000000-0000-4000-a000-000000000007') = 0);

select count(*) as phase3_sql_assertions_passed from phase3_results;
rollback;
