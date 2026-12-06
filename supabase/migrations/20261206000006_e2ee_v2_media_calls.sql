-- Always On: E2E v2 (signed prekeys + ephemeral keys = forward secrecy; sender keys
-- for groups and channels, so every conversation is end-to-end encrypted), key
-- deletion after delivery, delivery/read receipts, history sync, chunked video
-- uploads (no 50 MB limit), video edits, free P2P calls/live.

-- signed prekeys: rotated weekly; old private halves are erased on the device -------
create table public.device_prekeys (
  id uuid primary key,
  device_id uuid not null references public.devices(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  pk text not null,          -- X25519, base64url
  sig text not null,         -- device Ed25519 signature over the prekey
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '8 days'
);
create index on public.device_prekeys (device_id, created_at desc);
alter table public.device_prekeys enable row level security;
create policy "prekeys are public" on public.device_prekeys for select to authenticated using (true);
create policy "publish own prekeys" on public.device_prekeys for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.devices d where d.id = device_id and d.user_id = auth.uid()));
create policy "delete own prekeys" on public.device_prekeys for delete to authenticated using (user_id = auth.uid());

-- every conversation is end-to-end encrypted now (groups and channels via sender keys)
alter table public.conversations drop constraint if exists conversations_check1;
do $$
declare c text;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.conversations'::regclass and contype = 'c'
              and pg_get_constraintdef(oid) ilike '%channel%e2e%' loop
    execute format('alter table public.conversations drop constraint %I', c);
  end loop;
end $$;
update public.conversations set e2e = true where not e2e;
alter table public.conversations add column member_epoch integer not null default 0;

-- removing a member bumps the epoch: every sender starts a fresh sender key
create or replace function public.members_epoch() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.conversations set member_epoch = member_epoch + 1 where id = old.conversation_id;
  return null;
end $$;
create trigger members_epoch after delete on public.conversation_members
  for each row execute function public.members_epoch();

-- messages v2
alter table public.messages drop constraint if exists messages_kind_check;
do $$
declare c text;
begin
  for c in select conname from pg_constraint
            where conrelid = 'public.messages'::regclass and contype = 'c' and pg_get_constraintdef(oid) ilike '%kind%' loop
    execute format('alter table public.messages drop constraint %I', c);
  end loop;
end $$;
alter table public.messages
  add constraint messages_kind_check check (kind in ('e2e', 'group', 'text', 'system')),
  add constraint messages_cipher_check check (kind not in ('e2e', 'group') or ciphertext is not null or deleted_at is not null),
  add constraint messages_plain_check check (kind in ('e2e', 'group') or ciphertext is null),
  add column eph_pk text,                 -- e2e: per-message ephemeral X25519 public key
  add column signature text,              -- sender device Ed25519 signature over the envelope
  add column sk_key_id uuid,              -- group: sender key id
  add column sk_iteration integer,        -- group: chain position
  add column epoch integer;               -- group: member epoch the key belongs to
alter table public.message_keys add column prekey_id uuid;

drop policy "members send messages" on public.messages;
create policy "members send messages" on public.messages
  for insert to authenticated with check (
    sender_id = auth.uid()
    and public.is_member(conversation_id)
    and not public.is_suspended()
    and messages.kind in ('e2e', 'group')
    and exists (select 1 from public.devices d
                 where d.id = messages.sender_device_id and d.user_id = auth.uid() and d.revoked_at is null)
    and exists (select 1 from public.conversations c
                 where c.id = messages.conversation_id
                   and (messages.kind = 'e2e' or c.kind in ('group', 'channel'))
                   -- in channels only admins post; anyone may send hidden key-distribution (e2e) messages
                   and (c.kind <> 'channel' or messages.kind = 'e2e' or public.member_role(c.id) in ('owner', 'admin'))));

-- message rate limit + message notification (generic text: the server cannot read it)
create or replace function public.messages_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.hit_rate_limit('message', 120, interval '1 minute');
  return new;
end $$;
create trigger messages_before_insert before insert on public.messages
  for each row execute function public.messages_before_insert();

-- a visible message is flagged by the client with signature + (group) or by wrap count;
-- notifications are sent for direct chats and groups up to 256 members, not channels
create or replace function public.notify_message(p_message uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m public.messages;
  c public.conversations;
  r record;
begin
  select * into m from public.messages where id = p_message and sender_id = auth.uid();
  if m.id is null then return; end if;
  select * into c from public.conversations where id = m.conversation_id;
  if c.kind = 'channel' or (select count(*) from public.conversation_members where conversation_id = c.id) > 256 then return; end if;
  for r in select user_id from public.conversation_members
            where conversation_id = c.id and user_id <> auth.uid() and accepted
              and (muted_until is null or muted_until < now()) loop
    perform public.notify(r.user_id, 'message', auth.uid(), null, c.id, null, null,
      case when c.kind = 'direct' then 'Pesan baru' else 'Pesan baru di ' || coalesce(c.title, 'grup') end);
  end loop;
end $$;

-- delivery: a device acknowledges keys it has opened and cached; the server forgets them
create or replace function public.ack_message_keys(p_device uuid, p_message_ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.devices where id = p_device and user_id = auth.uid()) then
    raise exception 'not your device';
  end if;
  delete from public.message_keys where device_id = p_device and message_id = any (p_message_ids);
  update public.conversation_members cm set last_delivered_at = now()
   where cm.user_id = auth.uid()
     and cm.conversation_id in (select conversation_id from public.messages where id = any (p_message_ids));
end $$;

-- receipts for my messages (respects each member's read_receipts setting)
create or replace function public.conversation_receipts(p_conversation uuid)
returns table (user_id uuid, delivered_at timestamptz, read_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select cm.user_id, cm.last_delivered_at,
         case when (public.settings_of(cm.user_id)).read_receipts and (public.settings_of(auth.uid())).read_receipts
              then cm.last_read_at end
    from public.conversation_members cm
   where cm.conversation_id = p_conversation and cm.user_id <> auth.uid() and public.is_member(p_conversation);
$$;

-- device list now carries the newest valid prekey of each device
drop function public.conversation_devices(uuid);
create or replace function public.conversation_devices(p_conversation uuid)
returns table (user_id uuid, device_id uuid, box_pk text, sign_pk text, cert text,
               identity_version integer, master_sign_pk text, prekey_id uuid, prekey_pk text, prekey_sig text)
language sql stable security definer set search_path = '' as $$
  select d.user_id, d.id, d.box_pk, d.sign_pk, d.cert, d.identity_version, i.master_sign_pk,
         pk.id, pk.pk, pk.sig
    from public.conversation_members cm
    join public.devices d on d.user_id = cm.user_id and d.revoked_at is null
    join public.user_identities i on i.user_id = d.user_id and i.version = d.identity_version
    left join lateral (select p.id, p.pk, p.sig from public.device_prekeys p
                        where p.device_id = d.id and p.expires_at > now()
                        order by p.created_at desc limit 1) pk on true
   where cm.conversation_id = p_conversation
     and public.is_member(p_conversation);
$$;

-- history sync bundle for a newly linked device
alter table public.device_link_requests
  add column history_path text,
  add column history_key_sealed text;
insert into storage.buckets (id, name, public) values ('device-sync', 'device-sync', false) on conflict (id) do nothing;
create policy "own sync bundles" on storage.objects for all to authenticated
  using (bucket_id = 'device-sync' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'device-sync' and (storage.foldername(name))[1] = auth.uid()::text);

-- media v2: chunked uploads, edits, external storage, custom thumbnail ----------------
alter table public.media
  add column parts integer not null default 1 check (parts between 1 and 400),
  add column edit jsonb not null default '{}',
  add column hls_base_url text,
  add column custom_poster_path text,
  add column phash text;

drop function public.create_video_upload(bigint, text, text);
create or replace function public.create_video_upload(
  p_size_bytes bigint, p_mime text, p_purpose text default 'post', p_parts integer default 1, p_edit jsonb default '{}'
) returns public.media
language plpgsql security definer set search_path = '' as $$
declare
  v public.media;
  v_open integer;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if public.is_suspended() then raise exception 'ACCOUNT_SUSPENDED'; end if;
  if p_mime is null or p_mime !~ '^video/' then raise exception 'unsupported type'; end if;
  select count(*) into v_open from public.media
   where owner_id = auth.uid() and status = 'uploading' and created_at > now() - interval '1 day';
  if v_open >= 5 then raise exception 'too many pending uploads'; end if;
  insert into public.media (owner_id, kind, purpose, mime, size_bytes, parts, edit)
  values (auth.uid(), 'video', p_purpose, p_mime, p_size_bytes, greatest(1, p_parts), coalesce(p_edit, '{}'))
  returning * into v;
  update public.media set source_path = auth.uid()::text || '/' || v.id::text || '/source'
   where id = v.id returning * into v;
  return v;
end $$;
revoke execute on function public.create_video_upload(bigint, text, text, integer, jsonb) from public, anon;
grant execute on function public.create_video_upload(bigint, text, text, integer, jsonb) to authenticated;

-- part naming: 1 part = "<source>", N parts = "<source>.part-00001" ... "<source>.part-0000N"
create or replace function public.finish_video_upload(p_media_id uuid) returns public.media
language plpgsql security definer set search_path = '' as $$
declare
  v public.media;
  missing integer;
begin
  update public.media set status = 'queued'
   where id = p_media_id and owner_id = auth.uid() and status = 'uploading'
  returning * into v;
  if v.id is null then raise exception 'media not found or already submitted'; end if;
  select count(*) into missing from generate_series(1, v.parts) g
   where not exists (select 1 from storage.objects o where o.bucket_id = 'video-src'
                      and o.name = case when v.parts = 1 then v.source_path
                                        else v.source_path || '.part-' || lpad(g::text, 5, '0') end);
  if missing > 0 then
    update public.media set status = 'uploading' where id = v.id;
    raise exception 'source file not uploaded (% parts missing)', missing;
  end if;
  insert into public.transcode_jobs (media_id) values (v.id)
  on conflict (media_id) do update set status = 'queued', run_after = now(), last_error = null;
  return v;
end $$;

drop policy "upload own video source" on storage.objects;
create policy "upload own video source" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'video-src'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (select 1 from public.media m
                 where m.owner_id = auth.uid() and m.status = 'uploading'
                   and (name = m.source_path or name like m.source_path || '.part-%')));

drop function public.claim_transcode_job(text, integer);
create or replace function public.claim_transcode_job(p_worker text, p_lease_seconds integer default 1800)
returns table (job_id uuid, media_id uuid, owner_id uuid, source_path text, attempts integer, mime text,
               parts integer, edit jsonb, custom_poster_path text)
language plpgsql security definer set search_path = '' as $$
declare v_job uuid;
begin
  select j.id into v_job from public.transcode_jobs j
   where (j.status = 'queued' and j.run_after <= now())
      or (j.status = 'running' and j.locked_at < now() - make_interval(secs => p_lease_seconds))
   order by j.created_at
   for update skip locked
   limit 1;
  if v_job is null then return; end if;
  update public.transcode_jobs j set status = 'running', attempts = j.attempts + 1, locked_by = p_worker, locked_at = now()
   where j.id = v_job;
  update public.media m set status = 'processing'
   where m.id = (select tj.media_id from public.transcode_jobs tj where tj.id = v_job);
  return query
    select j.id, m.id, m.owner_id, m.source_path, j.attempts, m.mime, m.parts, m.edit, m.custom_poster_path
      from public.transcode_jobs j join public.media m on m.id = j.media_id
     where j.id = v_job;
end $$;

drop function public.complete_transcode_job(uuid, text, text, integer, integer, integer, jsonb);
create or replace function public.complete_transcode_job(
  p_job_id uuid, p_hls_path text, p_poster_path text,
  p_duration_ms integer, p_width integer, p_height integer, p_renditions jsonb,
  p_base_url text default null, p_phash text default null
) returns void
language plpgsql security definer set search_path = '' as $$
declare v_media uuid;
begin
  update public.transcode_jobs set status = 'done', locked_by = null, last_error = null
   where id = p_job_id and status = 'running'
  returning media_id into v_media;
  if v_media is null then raise exception 'job not running'; end if;
  update public.media
     set status = 'ready', hls_path = p_hls_path, poster_path = p_poster_path,
         duration_ms = p_duration_ms, width = p_width, height = p_height,
         renditions = coalesce(p_renditions, '[]'::jsonb), error = null, ready_at = now(),
         hls_base_url = p_base_url, phash = p_phash
   where id = v_media;
end $$;

-- known-abuse image hashes (loaded by the operator from an approved hash-sharing program)
create table public.image_hash_blocklist (
  hash text primary key,
  source text not null,
  added_at timestamptz not null default now()
);
alter table public.image_hash_blocklist enable row level security; -- service role only

revoke execute on function public.claim_transcode_job(text, integer) from public, anon, authenticated;
revoke execute on function public.complete_transcode_job(uuid, text, text, integer, integer, integer, jsonb, text, text) from public, anon, authenticated;
grant execute on function public.claim_transcode_job(text, integer) to service_role;
grant execute on function public.complete_transcode_job(uuid, text, text, integer, integer, integer, jsonb, text, text) to service_role;

-- calls & live: free peer-to-peer by default, LiveKit optional ------------------------
alter table public.calls add column transport text not null default 'p2p' check (transport in ('p2p', 'livekit'));
alter table public.live_streams add column transport text not null default 'p2p' check (transport in ('p2p', 'livekit'));

drop function public.start_call(uuid, text);
create or replace function public.start_call(p_conversation uuid, p_kind text, p_transport text default 'p2p')
returns public.calls
language plpgsql security definer set search_path = '' as $$
declare
  v public.calls;
  c public.conversations;
  r record;
begin
  if not public.is_member(p_conversation) then raise exception 'not a member'; end if;
  select * into c from public.conversations where id = p_conversation;
  if c.kind = 'channel' then raise exception 'no calls in channels'; end if;
  if c.kind = 'direct' then
    for r in select user_id from public.conversation_members where conversation_id = c.id and user_id <> auth.uid() loop
      if not public.policy_allows((public.settings_of(r.user_id)).call_policy, r.user_id, auth.uid()) then
        raise exception 'CALLS_NOT_ALLOWED';
      end if;
    end loop;
  end if;
  insert into public.calls (conversation_id, kind, started_by, e2ee, transport)
  values (p_conversation, p_kind, auth.uid(), true, p_transport)
  returning * into v;
  insert into public.call_participants (call_id, user_id) values (v.id, auth.uid());
  for r in select user_id from public.conversation_members where conversation_id = c.id and user_id <> auth.uid() loop
    perform public.notify(r.user_id, 'call', auth.uid(), null, c.id, v.id, null,
      case when p_kind = 'video' then 'Panggilan video masuk' else 'Panggilan suara masuk' end);
  end loop;
  return v;
end $$;
revoke execute on function public.start_call(uuid, text, text) from public, anon;
grant execute on function public.start_call(uuid, text, text) to authenticated;

drop function public.create_live(text);
create or replace function public.create_live(p_title text, p_transport text default 'p2p') returns public.live_streams
language plpgsql security definer set search_path = '' as $$
declare
  v public.live_streams;
  v_tier text;
  r record;
begin
  select age_tier into v_tier from public.account_private where user_id = auth.uid();
  if v_tier is null then raise exception 'finish onboarding first'; end if;
  if v_tier = 'teen' then raise exception 'LIVE_ADULTS_ONLY'; end if;
  if public.is_suspended() then raise exception 'ACCOUNT_SUSPENDED'; end if;
  insert into public.live_streams (host_id, title, transport) values (auth.uid(), p_title, p_transport) returning * into v;
  for r in select follower_id from public.follows where followee_id = auth.uid() and status = 'active' limit 5000 loop
    perform public.notify(r.follower_id, 'live', auth.uid(), null, null, null, v.id, left(p_title, 120));
  end loop;
  return v;
end $$;
revoke execute on function public.create_live(text, text) from public, anon;
grant execute on function public.create_live(text, text) to authenticated;

-- P2P live: the host marks the stream live once the camera is on (no SFU webhook)
create or replace function public.go_live(p_live uuid) returns void
language sql security definer set search_path = '' as $$
  update public.live_streams set status = 'live', started_at = coalesce(started_at, now())
   where id = p_live and host_id = auth.uid() and status = 'starting';
$$;
create or replace function public.set_live_viewers(p_live uuid, p_count integer) returns void
language sql security definer set search_path = '' as $$
  update public.live_streams set viewer_count = greatest(p_count, 0), peak_viewers = greatest(peak_viewers, p_count)
   where id = p_live and host_id = auth.uid();
$$;

-- push subscriptions (Web Push for browsers/PWA, Expo for Android/iOS apps) -----------
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('webpush', 'expo')),
  endpoint text not null unique,          -- web push endpoint URL or Expo push token
  p256dh text,
  auth text,
  user_agent text,
  created_at timestamptz not null default now(),
  last_used_at timestamptz
);
create index on public.push_subscriptions (user_id);
alter table public.push_subscriptions enable row level security;
create policy "own push subscriptions" on public.push_subscriptions for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

do $$
declare f text;
begin
  foreach f in array array['public.notify_message(uuid)', 'public.ack_message_keys(uuid, uuid[])',
    'public.conversation_receipts(uuid)', 'public.go_live(uuid)', 'public.set_live_viewers(uuid, integer)']
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

alter publication supabase_realtime add table public.notifications, public.stories, public.posts;

-- groups and channels are always end-to-end encrypted now
create or replace function public.create_group(
  p_title text, p_member_ids uuid[], p_kind text default 'group', p_e2e boolean default true
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_kind not in ('group', 'channel') then raise exception 'invalid kind'; end if;
  if coalesce(array_length(p_member_ids, 1), 0) > 1023 then raise exception 'too many members'; end if;
  perform public.hit_rate_limit('new_group', 20, interval '1 day');
  insert into public.conversations (kind, title, created_by, e2e) values (p_kind, p_title, auth.uid(), true)
  returning id into v_id;
  insert into public.conversation_members (conversation_id, user_id, role) values (v_id, auth.uid(), 'owner');
  insert into public.conversation_members (conversation_id, user_id, role)
  select v_id, m, case when p_kind = 'channel' then 'subscriber' else 'member' end
    from unnest(p_member_ids) m
   where m <> auth.uid()
     and exists (select 1 from public.profiles p where p.id = m and p.onboarded)
     and not public.is_blocked_between(auth.uid(), m)
  on conflict do nothing;
  return v_id;
end $$;
