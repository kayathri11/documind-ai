-- Unpublished Phase 3 baseline and security cutover. Keep DDL, grants and policies in one transaction.
begin;

do $$
begin
  if exists (
    select 1 from pg_catalog.pg_class
    where oid in ('storage.buckets'::regclass, 'storage.objects'::regclass) and not relrowsecurity
  ) then
    raise exception 'Phase 3 requires RLS on Supabase Storage tables';
  end if;
  if exists (select 1 from storage.buckets where id = 'documents' and public is distinct from false) then
    raise exception 'Phase 3 requires a private documents bucket';
  end if;

  if to_regclass('public.profiles') is null then
    create table public.profiles (
      id uuid primary key, full_name text, created_at timestamptz not null default now()
    );
  end if;
  if to_regclass('public.documents') is null then
    create table public.documents (
      id uuid primary key default gen_random_uuid(), user_id uuid not null,
      file_name text not null, file_path text not null, file_size bigint not null,
      status text not null default 'pending', created_at timestamptz not null default now()
    );
  end if;
  if to_regclass('public.conversations') is null then
    create table public.conversations (
      id uuid primary key default gen_random_uuid(), document_id uuid not null, user_id uuid not null,
      title text, created_at timestamptz not null default now()
    );
  end if;
  if to_regclass('public.messages') is null then
    create table public.messages (
      id uuid primary key default gen_random_uuid(), conversation_id uuid not null,
      role text not null, content text not null, created_at timestamptz not null default now()
    );
  end if;
end;
$$;

-- Lock the adoption targets while inspecting their definitions, normalizing constraints and data.
lock table public.profiles, public.documents, public.conversations, public.messages in access exclusive mode;

do $$
declare
  spec record;
  col_type regtype;
begin
  if exists (
    select 1 from pg_class c
    where c.oid in ('public.profiles'::regclass, 'public.documents'::regclass,
                    'public.conversations'::regclass, 'public.messages'::regclass)
      and (c.relkind <> 'r' or c.relispartition or exists (select 1 from pg_inherits i where i.inhparent = c.oid or i.inhrelid = c.oid))
  ) then
    raise exception 'Phase 3 requires ordinary, non-inherited application tables';
  end if;

  -- Older profiles only need an id and display name. Backfill the new timestamp without rewriting either.
  if not exists (
    select 1 from pg_attribute where attrelid = 'public.profiles'::regclass and attname = 'created_at' and not attisdropped
  ) then
    alter table public.profiles add column created_at timestamptz not null default now();
  end if;

  for spec in select * from (values
    ('profiles', 'id', 'uuid'), ('profiles', 'full_name', 'text'), ('profiles', 'created_at', 'timestamptz'),
    ('documents', 'id', 'uuid'), ('documents', 'user_id', 'uuid'), ('documents', 'file_name', 'text'),
    ('documents', 'file_path', 'text'), ('documents', 'file_size', 'bigint'), ('documents', 'status', 'text'),
    ('documents', 'created_at', 'timestamptz'),
    ('conversations', 'id', 'uuid'), ('conversations', 'document_id', 'uuid'), ('conversations', 'user_id', 'uuid'),
    ('conversations', 'title', 'text'), ('conversations', 'created_at', 'timestamptz'),
    ('messages', 'id', 'uuid'), ('messages', 'conversation_id', 'uuid'), ('messages', 'role', 'text'),
    ('messages', 'content', 'text'), ('messages', 'created_at', 'timestamptz')
  ) as c(relation, column_name, expected) loop
    -- The legacy conversation owner is implicit in its document. Add it after validation.
    if spec.relation = 'conversations' and spec.column_name = 'user_id' and not exists (
      select 1 from pg_attribute where attrelid = 'public.conversations'::regclass
        and attname = 'user_id' and not attisdropped
    ) then
      continue;
    end if;
    select atttypid into col_type from pg_attribute
    where attrelid = format('public.%I', spec.relation)::regclass
      and attname = spec.column_name and not attisdropped and attgenerated = '' and attidentity = '';
    if col_type is distinct from spec.expected::regtype
       and not (spec.column_name = 'file_size' and coalesce(col_type = 'integer'::regtype, false)) then
      raise exception 'Phase 3 legacy column public.%.% must have type %', spec.relation, spec.column_name, spec.expected;
    end if;
  end loop;

  for spec in select * from (values
    ('profiles', array['id','full_name','created_at']),
    ('documents', array['id','user_id','file_name','file_path','file_size','status','created_at']),
    ('conversations', array['id','document_id','user_id','title','created_at']),
    ('messages', array['id','conversation_id','role','content','created_at'])
  ) as t(relation, supported_columns) loop
    if not exists (
      select 1 from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attname = 'id'
      where c.conrelid = format('public.%I', spec.relation)::regclass
        and c.contype = 'p' and c.conkey = array[a.attnum] and c.convalidated and not c.condeferrable
    ) then
      raise exception 'Phase 3 requires a non-deferrable primary key on public.%(id)', spec.relation;
    end if;
    if exists (
      select 1 from pg_attribute a join pg_type t on t.oid = a.atttypid
      where a.attrelid = format('public.%I', spec.relation)::regclass and a.attnum > 0 and not a.attisdropped
        and not (a.attname = any(spec.supported_columns)) and (a.attnotnull or t.typnotnull)
        and not a.atthasdef and t.typdefaultbin is null and a.attidentity = '' and a.attgenerated = ''
    ) then
      raise exception 'Phase 3 found an unsupported required column on public.%', spec.relation;
    end if;
  end loop;
end;
$$;

do $$
begin
  alter table public.conversations add column if not exists user_id uuid;

  if exists (
    select 1 from public.conversations c left join public.documents d on d.id = c.document_id
    where d.id is null or d.user_id is null
      or (c.user_id is not null and c.user_id is distinct from d.user_id)
  ) then
    raise exception 'Phase 3 cannot establish conversation ownership: missing document or conflicting owner';
  end if;

  if exists (select 1 from public.conversations where user_id is null) then
    if exists (
      select 1 from pg_trigger where tgrelid = 'public.conversations'::regclass
        and not tgisinternal and tgenabled in ('O', 'A') and (tgtype & 16) <> 0
    ) then
      raise exception 'Phase 3 conversation owner backfill requires review of existing UPDATE triggers';
    end if;

    update public.conversations c set user_id = d.user_id
    from public.documents d where d.id = c.document_id and c.user_id is null;
  end if;
end;
$$;

-- Enforce the same contract on fresh and legacy tables. Invalid legacy rows abort the entire transaction.
alter table public.profiles
  alter column full_name drop not null,
  alter column created_at set not null,
  alter column created_at set default now();
alter table public.documents
  alter column id set default gen_random_uuid(),
  alter column user_id set not null,
  alter column file_name set not null,
  alter column file_path set not null,
  alter column file_size set not null,
  alter column status set not null,
  alter column status set default 'pending',
  alter column created_at set not null,
  alter column created_at set default now(),
  add column storage_state text not null default 'ready',
  add column content_sha256 text,
  add column upload_touched_at timestamptz,
  add constraint documind_documents_identity unique (id, user_id),
  add constraint documind_documents_canonical_path check (file_path = user_id::text || '/' || id::text || '/document.pdf'),
  add constraint documind_documents_size check (file_size between 1 and 10485760),
  add constraint documind_documents_name check (char_length(file_name) between 1 and 255),
  add constraint documind_documents_status check (status in ('pending', 'processing', 'completed', 'failed')),
  add constraint documind_documents_storage_state check (storage_state in ('uploading', 'ready', 'deleting')),
  add constraint documind_documents_upload_identity check (
    (content_sha256 is null and upload_touched_at is null and storage_state <> 'uploading') or
    (content_sha256 is not null and content_sha256 ~ '^[0-9a-f]{64}$' and upload_touched_at is not null)
  );
alter table public.conversations
  alter column id set default gen_random_uuid(),
  alter column document_id set not null,
  alter column user_id set not null,
  alter column title drop not null,
  alter column created_at set not null,
  alter column created_at set default now(),
  add constraint documind_conversations_title check (char_length(title) between 1 and 255);
alter table public.messages
  alter column id set default gen_random_uuid(),
  alter column conversation_id set not null,
  alter column role set not null,
  alter column content set not null,
  alter column created_at set not null,
  alter column created_at set default now(),
  add constraint documind_messages_role check (role in ('user', 'assistant')),
  add constraint documind_messages_content check (char_length(btrim(content)) >= 1 and char_length(content) <= 32000);

-- Replace only recognized foreign keys on managed relationships. Reject an overlapping foreign key
-- to a different table or column, since silently removing it could change unrelated behavior.
do $$
declare
  spec record;
  existing record;
  source_keys smallint[];
  target_keys smallint[];
  source_table regclass;
  target_table regclass;
  legacy_conversation_fk name;
begin
  for spec in select * from (values
    ('public.profiles', array['id'], 'auth.users', array['id'], 'cascade', 'documind_profiles_owner_fk'),
    ('public.documents', array['user_id'], 'auth.users', array['id'], 'restrict', 'documind_documents_owner_fk'),
    ('public.conversations', array['document_id','user_id'], 'public.documents', array['id','user_id'], 'cascade', 'documind_conversations_document_owner_fk'),
    ('public.messages', array['conversation_id'], 'public.conversations', array['id'], 'cascade', 'documind_messages_conversation_fk')
  ) as f(source_name, source_columns, target_name, target_columns, on_delete, constraint_name) loop
    source_table := spec.source_name::regclass;
    target_table := spec.target_name::regclass;
    select array_agg(a.attnum order by n.position) into source_keys
    from unnest(spec.source_columns) with ordinality n(name, position)
    join pg_attribute a on a.attrelid = source_table and a.attname = n.name and not a.attisdropped;
    select array_agg(a.attnum order by n.position) into target_keys
    from unnest(spec.target_columns) with ordinality n(name, position)
    join pg_attribute a on a.attrelid = target_table and a.attname = n.name and not a.attisdropped;

    for existing in select * from pg_constraint
      where contype = 'f' and conrelid = source_table and conkey && source_keys
    loop
      if spec.source_name = 'public.conversations'
        and existing.conname = 'conversations_document_id_fkey'
        and existing.conkey = array[source_keys[1]]
        and existing.confrelid = target_table and existing.confkey = array[target_keys[1]] then
        legacy_conversation_fk := existing.conname;
        continue;
      end if;
      if existing.conkey <> source_keys or existing.confrelid <> target_table or existing.confkey <> target_keys then
        raise exception 'Phase 3 foreign key %.% needs explicit review before adoption', source_table, existing.conname;
      end if;
      execute format('alter table %s drop constraint %I', source_table, existing.conname);
    end loop;
    execute format(
      'alter table %s add constraint %I foreign key (%s) references %s (%s) on delete %s',
      source_table, spec.constraint_name, array_to_string(spec.source_columns, ', '),
      target_table, array_to_string(spec.target_columns, ', '), spec.on_delete
    );
  end loop;

  -- Keep the old document reference until the composite ownership constraint has validated.
  if legacy_conversation_fk is not null then
    execute format('alter table public.conversations drop constraint %I', legacy_conversation_fk);
  end if;
end;
$$;

create unique index documind_documents_content_idx on public.documents (user_id, content_sha256, file_size, file_name)
  where content_sha256 is not null;
create index documind_documents_listing_idx on public.documents (user_id, created_at desc, id desc);
create index documind_conversations_document_scope_idx on public.conversations (document_id, user_id);
create index documind_conversations_listing_idx on public.conversations (user_id, created_at desc);
create index documind_messages_listing_idx on public.messages (conversation_id, created_at, id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 10485760, array['application/pdf'])
on conflict (id) do nothing;

alter table public.profiles enable row level security;
alter table public.documents enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;

-- Reset both table and historical column grants. Existing permissive RLS policies
-- cannot widen the owner filters or re-enable writes without a matching grant.
do $$
declare
  relation text;
  columns text;
begin
  foreach relation in array array['profiles', 'documents', 'conversations', 'messages'] loop
    select string_agg(quote_ident(attname), ', ' order by attnum) into columns
    from pg_catalog.pg_attribute
    where attrelid = format('public.%I', relation)::regclass and attnum > 0 and not attisdropped;

    execute format('revoke all privileges on table public.%I from public, anon, authenticated, service_role', relation);
    execute format(
      'revoke all privileges (%s) on table public.%I from public, anon, authenticated, service_role', columns, relation
    );
    execute format(
      'create policy documind_no_anonymous_access on public.%I as restrictive for all to anon using (false) with check (false)',
      relation
    );
    execute format('create policy documind_read on public.%I for select to authenticated using (true)', relation);
  end loop;
end;
$$;

grant select (id, full_name) on public.profiles to authenticated;
grant select (id, user_id, file_name, file_path, file_size, status, storage_state, created_at)
  on public.documents to authenticated;
grant select (id, document_id, user_id, title, created_at) on public.conversations to authenticated;
grant select (id, conversation_id, role, content, created_at) on public.messages to authenticated;
grant select, delete on public.documents to service_role;
grant update (storage_state) on public.documents to service_role;

create policy documind_owner_read on public.profiles as restrictive for select to authenticated
  using (id = (select auth.uid()));

create policy documind_owner_read on public.documents as restrictive for select to authenticated
  using (user_id = (select auth.uid()));

create policy documind_owner_read on public.conversations as restrictive for select to authenticated
  using (user_id = (select auth.uid()) and exists (
    select 1 from public.documents d
    where d.id = conversations.document_id and d.user_id = conversations.user_id and d.storage_state = 'ready'
  ));

create policy documind_owner_read on public.messages as restrictive for select to authenticated
  using (exists (select 1 from public.conversations c where c.id = messages.conversation_id));

-- Include restrictive write policies so a future accidental table grant alone cannot reopen writes.
do $$
declare
  relation text;
begin
  foreach relation in array array['profiles', 'documents', 'conversations', 'messages'] loop
    execute format('create policy documind_no_client_insert on public.%I as restrictive for insert to authenticated with check (false)', relation);
    execute format('create policy documind_no_client_update on public.%I as restrictive for update to authenticated using (false) with check (false)', relation);
    execute format('create policy documind_no_client_delete on public.%I as restrictive for delete to authenticated using (false)', relation);
  end loop;
end;
$$;

-- A permissive legacy policy for this bucket cannot override the browser-role block.
-- Keep policies for other buckets unchanged. All document object operations use the Storage API.
create policy documind_server_only_objects on storage.objects as restrictive for all to anon, authenticated
  using (bucket_id <> 'documents') with check (bucket_id <> 'documents');
create policy documind_server_only_bucket on storage.buckets as restrictive for all to anon, authenticated
  using (id <> 'documents') with check (id <> 'documents');

create function public.documind_create_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, nullif(left(btrim(new.raw_user_meta_data ->> 'full_name'), 255), ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

revoke all privileges on function public.documind_create_profile() from public, anon, authenticated, service_role;

create trigger zz_documind_create_profile after insert on auth.users
  for each row execute function public.documind_create_profile();

insert into public.profiles (id, full_name)
select id, nullif(left(btrim(raw_user_meta_data ->> 'full_name'), 255), '') from auth.users
on conflict (id) do nothing;

create table public.documind_upload_windows (
  user_id uuid primary key references auth.users (id) on delete cascade,
  reset_at timestamptz not null,
  attempts integer not null check (attempts > 0)
);
create table public.documind_upload_keys (
  user_id uuid not null,
  retry_key uuid not null,
  document_id uuid not null,
  primary key (user_id, retry_key),
  foreign key (document_id, user_id) references public.documents (id, user_id) on delete cascade
);
create index documind_upload_keys_document_idx on public.documind_upload_keys (document_id, user_id);
alter table public.documind_upload_windows enable row level security;
alter table public.documind_upload_keys enable row level security;
revoke all privileges on public.documind_upload_windows, public.documind_upload_keys
  from public, anon, authenticated, service_role;

-- Explicit revocations do not remove privileges inherited from other roles.
do $$
declare
  browser_role text;
  target record;
begin
  foreach browser_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = browser_role and (rolsuper or rolbypassrls)) then
      raise exception 'Phase 3 browser role % can bypass RLS', browser_role;
    end if;

    for target in select * from (values
      ('public.profiles'::regclass, array['id','full_name']),
      ('public.documents'::regclass, array['id','user_id','file_name','file_path','file_size','status','storage_state','created_at']),
      ('public.conversations'::regclass, array['id','document_id','user_id','title','created_at']),
      ('public.messages'::regclass, array['id','conversation_id','role','content','created_at']),
      ('public.documind_upload_windows'::regclass, array[]::text[]),
      ('public.documind_upload_keys'::regclass, array[]::text[])
    ) as managed(relation, authenticated_columns) loop
      if has_table_privilege(browser_role, target.relation, 'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
        or (case when current_setting('server_version_num')::integer >= 170000
                 then has_table_privilege(browser_role, target.relation, 'MAINTAIN') else false end)
        or has_any_column_privilege(browser_role, target.relation, 'INSERT,UPDATE,REFERENCES')
        or exists (
          select 1 from pg_attribute a where a.attrelid = target.relation and a.attnum > 0 and not a.attisdropped
            and (browser_role = 'anon' or not (a.attname = any(target.authenticated_columns)))
            and has_column_privilege(browser_role, target.relation, a.attnum, 'SELECT')
        ) then
        raise exception 'Phase 3 found unexpected effective grants for % on %', browser_role, target.relation;
      end if;
    end loop;
  end loop;
end;
$$;

-- One transaction-scoped lock per owner serializes admission, reservations and cancellation.
-- Read committed gives the statements after the lock a fresh view of preceding commits.
create function public.documind_lock_upload_owner(p_user uuid) returns void
language plpgsql set search_path = '' as $$
begin
  if p_user is null or current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Upload operations require an account and read committed isolation';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_user::text, 702319));
end;
$$;

create function public.documind_take_upload_attempt(p_user uuid, p_limit integer, p_window_seconds integer)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  tick timestamptz;
  window_row public.documind_upload_windows%rowtype;
begin
  if p_limit is null or p_limit not between 1 and 1000
     or p_window_seconds is null or p_window_seconds not between 1 and 86400 then
    raise exception 'Invalid upload rate settings';
  end if;
  perform public.documind_lock_upload_owner(p_user);
  tick := clock_timestamp();
  select * into window_row from public.documind_upload_windows where user_id = p_user;
  if not found or window_row.reset_at <= tick then
    insert into public.documind_upload_windows values (p_user, tick + make_interval(secs => p_window_seconds), 1)
    on conflict (user_id) do update set reset_at = excluded.reset_at, attempts = 1;
  elsif window_row.attempts >= p_limit then
    return greatest(1, ceil(extract(epoch from window_row.reset_at - tick))::integer);
  else
    update public.documind_upload_windows set attempts = attempts + 1 where user_id = p_user;
  end if;
  return 0;
end;
$$;

create function public.documind_reserve_upload(
  p_user uuid, p_key uuid, p_name text, p_size integer, p_digest text, p_quota bigint
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  reservation public.documents%rowtype;
  new_id uuid;
begin
  if p_size is null or p_size not between 1 and 10485760
     or p_quota is null or p_quota not between 1 and 1073741824
     or p_name is null or char_length(p_name) not between 1 and 255
     or p_digest is null or p_digest !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid upload reservation';
  end if;
  perform public.documind_lock_upload_owner(p_user);
  if p_key is not null then
    select d.* into reservation from public.documind_upload_keys k
    join public.documents d on (d.id, d.user_id) = (k.document_id, k.user_id)
    where k.user_id = p_user and k.retry_key = p_key for update of d;
    if found then
      if (reservation.file_name, reservation.file_size, reservation.content_sha256)
           is distinct from (p_name, p_size::bigint, p_digest) then
        return jsonb_build_object('outcome', 'conflict');
      end if;
    end if;
  end if;

  if reservation.id is null then
    select * into reservation from public.documents
    where user_id = p_user and content_sha256 = p_digest and file_size = p_size and file_name = p_name
    for update;
  end if;
  if reservation.id is null then
    -- Incomplete uploads and pending deletions reserve space until the row is safely removed.
    if (select coalesce(sum(file_size), 0) from public.documents where user_id = p_user) + p_size > p_quota then
      return jsonb_build_object('outcome', 'quota');
    end if;
    new_id := gen_random_uuid();
    insert into public.documents (id, user_id, file_name, file_path, file_size, storage_state, content_sha256, upload_touched_at)
    values (new_id, p_user, p_name, p_user::text || '/' || new_id::text || '/document.pdf', p_size,
            'uploading', p_digest, clock_timestamp()) returning * into reservation;
  elsif reservation.storage_state = 'uploading' then
    update public.documents set upload_touched_at = clock_timestamp() where id = reservation.id
    returning * into reservation;
  end if;

  if p_key is not null and reservation.storage_state <> 'deleting' and not exists (
    select 1 from public.documind_upload_keys where user_id = p_user and retry_key = p_key
  ) then
    if (select count(*) from public.documind_upload_keys where document_id = reservation.id and user_id = p_user) >= 16 then
      return jsonb_build_object('outcome', 'too_many_keys');
    end if;
    insert into public.documind_upload_keys values (p_user, p_key, reservation.id);
  end if;
  return jsonb_build_object('outcome', 'reserved', 'document', to_jsonb(reservation));
end;
$$;

create function public.documind_begin_document_delete(p_user uuid, p_document uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  target public.documents%rowtype;
begin
  perform public.documind_lock_upload_owner(p_user);
  select * into target from public.documents where id = p_document and user_id = p_user for update;
  if not found then return 'missing'; end if;
  if target.storage_state = 'uploading' and target.upload_touched_at > clock_timestamp() - interval '15 minutes' then
    return 'busy';
  end if;
  update public.documents set storage_state = 'deleting' where id = target.id and user_id = p_user;
  return 'deleting';
end;
$$;

revoke all on function public.documind_lock_upload_owner(uuid) from public, anon, authenticated, service_role;
revoke all on function public.documind_take_upload_attempt(uuid, integer, integer),
  public.documind_reserve_upload(uuid, uuid, text, integer, text, bigint),
  public.documind_begin_document_delete(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.documind_take_upload_attempt(uuid, integer, integer),
  public.documind_reserve_upload(uuid, uuid, text, integer, text, bigint),
  public.documind_begin_document_delete(uuid, uuid) to service_role;

commit;
