-- Synthetic rehearsal of the reported legacy catalog, in a fresh disposable stack only.
-- CHECK expressions, defaults, policy predicates and the trigger body are representative.
-- The catalog report gives their metadata, rather than their SQL bodies.
\set ON_ERROR_STOP on
begin;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  file_name text not null,
  file_path text not null unique,
  file_size bigint not null check (file_size > 0),
  status text not null default 'pending' check (status in ('pending', 'processing', 'completed', 'failed')),
  created_at timestamptz not null default now()
);
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.documents(id) on delete cascade,
  title text not null default 'New conversation',
  created_at timestamptz not null default now()
);
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null check (char_length(btrim(content)) > 0),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
alter table public.documents enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;

grant all privileges on public.profiles, public.documents, public.conversations, public.messages
  to anon, authenticated, service_role;
create policy "Users can view their own profile" on public.profiles for select to authenticated using (id = auth.uid());
create policy "Users can update their own profile" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());
create policy "Users can view their own documents" on public.documents for select to authenticated using (user_id = auth.uid());
create policy "Users can insert their own documents" on public.documents for insert to authenticated with check (user_id = auth.uid());
create policy "Users can update their own documents" on public.documents for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "Users can delete their own documents" on public.documents for delete to authenticated using (user_id = auth.uid());
create policy "Users can view their own conversations" on public.conversations for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id and d.user_id = auth.uid()));
create policy "Users can insert their own conversations" on public.conversations for insert to authenticated
  with check (exists (select 1 from public.documents d where d.id = document_id and d.user_id = auth.uid()));
create policy "Users can update their own conversations" on public.conversations for update to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id and d.user_id = auth.uid()))
  with check (exists (select 1 from public.documents d where d.id = document_id and d.user_id = auth.uid()));
create policy "Users can delete their own conversations" on public.conversations for delete to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id and d.user_id = auth.uid()));
create policy "Users can view their own messages" on public.messages for select to authenticated using (exists (
  select 1 from public.conversations c join public.documents d on d.id = c.document_id
  where c.id = conversation_id and d.user_id = auth.uid()
));
create policy "Users can insert their own user messages" on public.messages for insert to authenticated with check (
  role = 'user' and exists (
    select 1 from public.conversations c join public.documents d on d.id = c.document_id
    where c.id = conversation_id and d.user_id = auth.uid()
  ));
create policy "Users can delete their own messages" on public.messages for delete to authenticated using (exists (
  select 1 from public.conversations c join public.documents d on d.id = c.document_id
  where c.id = conversation_id and d.user_id = auth.uid()
));
create policy "Users can read their own PDFs" on storage.objects for select to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Users can upload their own PDFs" on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "Users can delete their own PDFs" on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name) values (new.id, new.raw_user_meta_data ->> 'full_name');
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

insert into auth.users (id, raw_user_meta_data) values
 ('10000000-0000-4000-a000-000000000001', '{"full_name":"Synthetic login A"}'),
 ('10000000-0000-4000-a000-000000000002', '{"full_name":"Synthetic login B"}');

update public.profiles set full_name = 'Preserve profile A', created_at = '2026-01-01', updated_at = '2026-01-10'
where id = '10000000-0000-4000-a000-000000000001';
update public.profiles set full_name = 'Preserve profile B', created_at = '2026-01-02', updated_at = '2026-01-11'
where id = '10000000-0000-4000-a000-000000000002';

insert into public.documents (id, user_id, file_name, file_path, file_size, status, created_at) values
 ('10000000-0000-4000-a000-000000000003', '10000000-0000-4000-a000-000000000001', 'legacy-a.pdf',
  '10000000-0000-4000-a000-000000000001/10000000-0000-4000-a000-000000000003/document.pdf',
  octet_length(E'%PDF-1.4\n% fixture a\n%%EOF\n'), 'completed', '2026-01-03'),
 ('10000000-0000-4000-a000-000000000004', '10000000-0000-4000-a000-000000000002', 'legacy-b.pdf',
  '10000000-0000-4000-a000-000000000002/10000000-0000-4000-a000-000000000004/document.pdf',
  octet_length(E'%PDF-1.4\n% fixture b\n%%EOF\n'), 'pending', '2026-01-04');

insert into public.conversations (id, document_id, title, created_at) values
 ('10000000-0000-4000-a000-000000000005', '10000000-0000-4000-a000-000000000003', 'Preserve title A', '2026-01-05'),
 ('10000000-0000-4000-a000-000000000006', '10000000-0000-4000-a000-000000000004', 'Preserve title B', '2026-01-06');

insert into public.messages (id, conversation_id, role, content, created_at) values
 ('10000000-0000-4000-a000-000000000007', '10000000-0000-4000-a000-000000000005', 'user', 'Preserve fixture question', '2026-01-07'),
 ('10000000-0000-4000-a000-000000000008', '10000000-0000-4000-a000-000000000005', 'assistant', 'Preserve fixture answer', '2026-01-08'),
 ('10000000-0000-4000-a000-000000000009', '10000000-0000-4000-a000-000000000006', 'user', 'Preserve isolated question', '2026-01-09');

-- Match the report's existing private bucket settings.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 10485760, array['application/pdf']);

commit;
