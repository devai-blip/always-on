-- Always On: end-to-end encrypted chat, multi-device
-- The server stores public keys, ciphertext and per-device wrapped message keys.
-- It never sees message text or keys. Protocol: packages/e2ee (AO-E2E v1).

-- identities & devices ---------------------------------------------------------
create table public.user_identities (
  user_id uuid primary key references auth.users(id) on delete cascade,
  master_sign_pk text not null,          -- Ed25519, base64url
  version integer not null default 1,    -- bumps on identity reset (contacts get a warning)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger user_identities_updated before update on public.user_identities
  for each row execute function public.set_updated_at();

create table public.devices (
  id uuid primary key,                   -- generated on the device, part of the signed cert
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  name text not null check (char_length(name) <= 60),
  platform text not null check (platform in ('ios', 'android', 'web')),
  box_pk text not null,                  -- X25519, base64url
  sign_pk text not null,                 -- Ed25519, base64url
  cert text not null,                    -- master-key signature over the device bundle
  identity_version integer not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  revoked_at timestamptz,
  revocation_sig text
);
create index on public.devices (user_id) where revoked_at is null;

-- QR device linking: the new device opens a request; an existing device approves it
create table public.device_link_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  eph_pk text not null,
  device_id uuid not null,
  device_name text not null check (char_length(device_name) <= 60),
  platform text not null check (platform in ('ios', 'android', 'web')),
  box_pk text not null,
  sign_pk text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  sealed_master text,                    -- master secret sealed to eph_pk by the approving device
  approved_by uuid references public.devices(id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '10 minutes'
);
create index on public.device_link_requests (user_id, created_at desc);

alter table public.user_identities enable row level security;
alter table public.devices enable row level security;
alter table public.device_link_requests enable row level security;

create policy "identities are public keys" on public.user_identities
  for select to authenticated using (true);
create policy "publish own identity" on public.user_identities
  for insert to authenticated with check (user_id = auth.uid());
create policy "reset own identity" on public.user_identities
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "devices are public keys" on public.devices
  for select to authenticated using (true);
create policy "register own device" on public.devices
  for insert to authenticated with check (user_id = auth.uid());
create policy "update own device" on public.devices
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create policy "own link requests" on public.device_link_requests
  for all to authenticated using (user_id = auth.uid() and expires_at > now())
  with check (user_id = auth.uid());

-- a device's keys never change after registration (only name, last_seen, revocation)
create or replace function public.devices_freeze_keys() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.box_pk <> old.box_pk or new.sign_pk <> old.sign_pk or new.cert <> old.cert
     or new.user_id <> old.user_id or new.identity_version <> old.identity_version then
    raise exception 'device keys are immutable';
  end if;
  if old.revoked_at is not null and new.revoked_at is null then
    raise exception 'revocation is permanent';
  end if;
  return new;
end $$;
create trigger devices_freeze_keys before update on public.devices
  for each row execute function public.devices_freeze_keys();

-- conversations ----------------------------------------------------------------
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('direct', 'group', 'channel')),
  title text check (char_length(title) <= 100),
  description text check (char_length(description) <= 500),
  avatar_path text,
  e2e boolean not null default true,
  direct_key text unique,                -- "<uuid>:<uuid>" sorted, direct chats only
  created_by uuid references auth.users(id) on delete set null,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((kind = 'direct') = (direct_key is not null)),
  check (kind <> 'channel' or e2e = false)  -- broadcast channels are cloud chats
);
create index on public.conversations (last_message_at desc);
create trigger conversations_updated before update on public.conversations
  for each row execute function public.set_updated_at();

create table public.conversation_members (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member', 'subscriber')),
  joined_at timestamptz not null default now(),
  last_read_at timestamptz,
  muted_until timestamptz,
  archived boolean not null default false,
  pinned boolean not null default false,
  primary key (conversation_id, user_id)
);
create index on public.conversation_members (user_id);
alter table public.conversation_members add constraint conversation_members_profile_fk
  foreign key (user_id) references public.profiles(id) on delete cascade;

create or replace function public.is_member(p_conversation uuid, p_user uuid default auth.uid())
returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.conversation_members
                  where conversation_id = p_conversation and user_id = p_user);
$$;

create or replace function public.member_role(p_conversation uuid) returns text
language sql stable security definer set search_path = '' as $$
  select role from public.conversation_members
   where conversation_id = p_conversation and user_id = auth.uid();
$$;

-- messages ---------------------------------------------------------------------
create table public.messages (
  id uuid primary key,                   -- generated on the sender device (bound into the AEAD)
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_id uuid references auth.users(id) on delete set null,
  sender_device_id uuid references public.devices(id) on delete set null,
  kind text not null check (kind in ('e2e', 'text', 'system')),
  ciphertext text,                       -- e2e: base64url(nonce || aead ciphertext)
  body text check (char_length(body) <= 10000), -- cloud chats only
  created_at timestamptz not null default now(),
  deleted_at timestamptz,
  expires_at timestamptz,
  check (kind <> 'e2e' or ciphertext is not null or deleted_at is not null),
  check (kind = 'e2e' or ciphertext is null)
);
create index on public.messages (conversation_id, created_at desc);
create index on public.messages (expires_at) where expires_at is not null;

-- one row per recipient device: the message key sealed for that device
create table public.message_keys (
  message_id uuid not null references public.messages(id) on delete cascade,
  device_id uuid not null references public.devices(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  wrapper_device_id uuid not null references public.devices(id) on delete cascade,
  wrapped text not null,                 -- base64url(nonce || crypto_box)
  created_at timestamptz not null default now(),
  primary key (message_id, device_id)
);
create index on public.message_keys (device_id, created_at desc);
create index on public.message_keys (recipient_id);

alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
alter table public.message_keys enable row level security;

create policy "members see conversation" on public.conversations
  for select to authenticated using (public.is_member(id));
create policy "admins edit conversation" on public.conversations
  for update to authenticated using (public.member_role(id) in ('owner', 'admin'))
  with check (public.member_role(id) in ('owner', 'admin'));

create policy "members see members" on public.conversation_members
  for select to authenticated using (public.is_member(conversation_id));
create policy "update own membership" on public.conversation_members
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "leave or remove" on public.conversation_members
  for delete to authenticated using (
    user_id = auth.uid() or public.member_role(conversation_id) in ('owner', 'admin'));

create policy "members read messages" on public.messages
  for select to authenticated using (public.is_member(conversation_id));
create policy "members send messages" on public.messages
  for insert to authenticated with check (
    sender_id = auth.uid()
    and public.is_member(conversation_id)
    and messages.kind <> 'system'
    and exists (select 1 from public.conversations c
                 where c.id = messages.conversation_id
                   and ((c.e2e and messages.kind = 'e2e') or (not c.e2e and messages.kind = 'text'))
                   and (c.kind <> 'channel' or public.member_role(c.id) in ('owner', 'admin')))
    and (messages.kind <> 'e2e' or exists (select 1 from public.devices d
                                   where d.id = messages.sender_device_id and d.user_id = auth.uid()
                                     and d.revoked_at is null)));

create policy "device reads its keys" on public.message_keys
  for select to authenticated using (recipient_id = auth.uid());
create policy "sender or own-device rewrap inserts keys" on public.message_keys
  for insert to authenticated with check (
    exists (select 1 from public.devices w
             where w.id = wrapper_device_id and w.user_id = auth.uid() and w.revoked_at is null)
    and exists (select 1 from public.devices d
                 where d.id = device_id and d.user_id = recipient_id and d.revoked_at is null)
    and public.is_member(conversation_id, recipient_id)
    and exists (select 1 from public.messages m
                 where m.id = message_id and m.conversation_id = message_keys.conversation_id
                   and (m.sender_id = auth.uid()          -- normal send
                        or recipient_id = auth.uid())));  -- history sync to my new device

-- keep conversations.last_message_at fresh
create or replace function public.messages_after_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.conversations set last_message_at = new.created_at where id = new.conversation_id;
  return null;
end $$;
create trigger messages_after_insert after insert on public.messages
  for each row execute function public.messages_after_insert();

-- conversation RPCs ------------------------------------------------------------
create or replace function public.get_or_create_direct(p_other uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_key text;
  v_id uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_other = auth.uid() then raise exception 'cannot chat with yourself here'; end if;
  if public.is_blocked_between(auth.uid(), p_other) then raise exception 'blocked'; end if;
  if not exists (select 1 from public.profiles where id = p_other and onboarded) then
    raise exception 'user not found';
  end if;
  v_key := least(auth.uid()::text, p_other::text) || ':' || greatest(auth.uid()::text, p_other::text);
  select id into v_id from public.conversations where direct_key = v_key;
  if v_id is null then
    insert into public.conversations (kind, direct_key, created_by, e2e)
    values ('direct', v_key, auth.uid(), true)
    on conflict (direct_key) do nothing
    returning id into v_id;
    if v_id is null then
      select id into v_id from public.conversations where direct_key = v_key;
    else
      insert into public.conversation_members (conversation_id, user_id, role)
      values (v_id, auth.uid(), 'member'), (v_id, p_other, 'member');
    end if;
  end if;
  return v_id;
end $$;

create or replace function public.create_group(
  p_title text, p_member_ids uuid[], p_kind text default 'group', p_e2e boolean default true
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_kind not in ('group', 'channel') then raise exception 'invalid kind'; end if;
  if coalesce(array_length(p_member_ids, 1), 0) > 1023 then raise exception 'too many members'; end if;
  insert into public.conversations (kind, title, created_by, e2e)
  values (p_kind, p_title, auth.uid(), case when p_kind = 'channel' then false else p_e2e end)
  returning id into v_id;
  insert into public.conversation_members (conversation_id, user_id, role)
  values (v_id, auth.uid(), 'owner');
  insert into public.conversation_members (conversation_id, user_id, role)
  select v_id, m, case when p_kind = 'channel' then 'subscriber' else 'member' end
    from unnest(p_member_ids) m
   where m <> auth.uid()
     and exists (select 1 from public.profiles p where p.id = m and p.onboarded)
     and not public.is_blocked_between(auth.uid(), m)
  on conflict do nothing;
  return v_id;
end $$;

create or replace function public.add_members(p_conversation uuid, p_member_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.member_role(p_conversation), '') not in ('owner', 'admin') then raise exception 'not an admin'; end if;
  insert into public.conversation_members (conversation_id, user_id, role)
  select p_conversation, m,
         case when (select kind from public.conversations where id = p_conversation) = 'channel'
              then 'subscriber' else 'member' end
    from unnest(p_member_ids) m
   where exists (select 1 from public.profiles p where p.id = m and p.onboarded)
     and not public.is_blocked_between(auth.uid(), m)
  on conflict do nothing;
end $$;

create or replace function public.mark_read(p_conversation uuid) returns void
language sql security definer set search_path = '' as $$
  update public.conversation_members set last_read_at = now()
   where conversation_id = p_conversation and user_id = auth.uid();
$$;

-- delete for everyone: sender wipes ciphertext and every device key
create or replace function public.delete_message_for_all(p_message uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.messages set ciphertext = null, body = null, deleted_at = now()
   where id = p_message and sender_id = auth.uid() and deleted_at is null;
  if not found then raise exception 'not allowed'; end if;
  delete from public.message_keys where message_id = p_message;
end $$;

-- device list for a conversation: every live device of every member
create or replace function public.conversation_devices(p_conversation uuid)
returns table (user_id uuid, device_id uuid, box_pk text, sign_pk text, cert text,
               identity_version integer, master_sign_pk text)
language sql stable security definer set search_path = '' as $$
  select d.user_id, d.id, d.box_pk, d.sign_pk, d.cert, d.identity_version, i.master_sign_pk
    from public.conversation_members cm
    join public.devices d on d.user_id = cm.user_id and d.revoked_at is null
    join public.user_identities i on i.user_id = d.user_id and i.version = d.identity_version
   where cm.conversation_id = p_conversation
     and public.is_member(p_conversation);
$$;

revoke execute on function public.get_or_create_direct(uuid) from public, anon;
revoke execute on function public.create_group(text, uuid[], text, boolean) from public, anon;
revoke execute on function public.add_members(uuid, uuid[]) from public, anon;
revoke execute on function public.mark_read(uuid) from public, anon;
revoke execute on function public.delete_message_for_all(uuid) from public, anon;
revoke execute on function public.conversation_devices(uuid) from public, anon;
grant execute on function public.get_or_create_direct(uuid) to authenticated;
grant execute on function public.create_group(text, uuid[], text, boolean) to authenticated;
grant execute on function public.add_members(uuid, uuid[]) to authenticated;
grant execute on function public.mark_read(uuid) to authenticated;
grant execute on function public.delete_message_for_all(uuid) to authenticated;
grant execute on function public.conversation_devices(uuid) to authenticated;

-- encrypted chat attachments (already encrypted on the device before upload)
insert into storage.buckets (id, name, public)
values ('chat-media', 'chat-media', false)
on conflict (id) do nothing;

create policy "members upload chat media" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'chat-media' and public.is_member(((storage.foldername(name))[1])::uuid));
create policy "members read chat media" on storage.objects
  for select to authenticated using (
    bucket_id = 'chat-media' and public.is_member(((storage.foldername(name))[1])::uuid));
