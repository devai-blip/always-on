-- Always On: voice/video calls and live streaming (media via LiveKit SFU)
-- Rooms: call_<calls.id>, live_<live_streams.id>. Tokens come from the
-- livekit-token edge function; room events from the livekit-webhook function.

create table public.calls (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  kind text not null check (kind in ('voice', 'video')),
  started_by uuid references auth.users(id) on delete set null,
  status text not null default 'ringing' check (status in ('ringing', 'active', 'ended', 'missed', 'declined')),
  e2ee boolean not null default true,    -- media keys are sent inside the E2E chat
  created_at timestamptz not null default now(),
  answered_at timestamptz,
  ended_at timestamptz
);
create index on public.calls (conversation_id, created_at desc);
-- one live call per conversation at a time
create unique index calls_one_open_per_conversation on public.calls (conversation_id)
  where status in ('ringing', 'active');

create table public.call_participants (
  call_id uuid not null references public.calls(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  primary key (call_id, user_id)
);
create index on public.call_participants (user_id);

create table public.live_streams (
  id uuid primary key default gen_random_uuid(),
  host_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  status text not null default 'starting' check (status in ('starting', 'live', 'ended')),
  viewer_count integer not null default 0,
  peak_viewers integer not null default 0,
  chat_slow_mode_seconds integer not null default 0 check (chat_slow_mode_seconds between 0 and 300),
  replay_media_id uuid references public.media(id) on delete set null,
  started_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.live_streams add constraint live_streams_host_profile_fk
  foreign key (host_id) references public.profiles(id) on delete cascade;
create index on public.live_streams (status, created_at desc);
create index on public.live_streams (host_id, created_at desc);
create unique index live_one_open_per_host on public.live_streams (host_id)
  where status in ('starting', 'live');

create table public.live_chat_messages (
  id uuid primary key default gen_random_uuid(),
  live_id uuid not null references public.live_streams(id) on delete cascade,
  author_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  body text not null check (char_length(body) between 1 and 300),
  created_at timestamptz not null default now()
);
alter table public.live_chat_messages add constraint live_chat_messages_author_profile_fk
  foreign key (author_id) references public.profiles(id) on delete cascade;
create index on public.live_chat_messages (live_id, created_at desc);
create index on public.live_chat_messages (author_id, created_at desc);

alter table public.calls enable row level security;
alter table public.call_participants enable row level security;
alter table public.live_streams enable row level security;
alter table public.live_chat_messages enable row level security;

create policy "members see calls" on public.calls
  for select to authenticated using (public.is_member(conversation_id));
create policy "members see call participants" on public.call_participants
  for select to authenticated using (
    exists (select 1 from public.calls c where c.id = call_id and public.is_member(c.conversation_id)));

create policy "live streams are public to signed-in users" on public.live_streams
  for select to authenticated using (public.can_see_user(auth.uid(), host_id));

create policy "live chat readable" on public.live_chat_messages
  for select to authenticated using (
    exists (select 1 from public.live_streams s
             where s.id = live_id and public.can_see_user(auth.uid(), s.host_id)));
create policy "chat while live" on public.live_chat_messages
  for insert to authenticated with check (
    author_id = auth.uid()
    and exists (select 1 from public.live_streams s
                 where s.id = live_id and s.status = 'live'
                   and not public.is_blocked_between(auth.uid(), s.host_id)));
create policy "host or author deletes chat" on public.live_chat_messages
  for delete to authenticated using (
    author_id = auth.uid()
    or exists (select 1 from public.live_streams s where s.id = live_id and s.host_id = auth.uid()));

-- live chat flood guard: 1 message per second, plus the stream's slow mode
create or replace function public.live_chat_rate_limit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_gap integer;
  v_last timestamptz;
begin
  select greatest(1, chat_slow_mode_seconds) into v_gap from public.live_streams where id = new.live_id;
  select max(created_at) into v_last from public.live_chat_messages
   where live_id = new.live_id and author_id = new.author_id;
  if v_last is not null and v_last > now() - make_interval(secs => v_gap) then
    raise exception 'SLOW_DOWN';
  end if;
  return new;
end $$;
create trigger live_chat_rate_limit before insert on public.live_chat_messages
  for each row execute function public.live_chat_rate_limit();

-- call RPCs --------------------------------------------------------------------
create or replace function public.start_call(p_conversation uuid, p_kind text) returns public.calls
language plpgsql security definer set search_path = '' as $$
declare v public.calls;
begin
  if not public.is_member(p_conversation) then raise exception 'not a member'; end if;
  if (select kind from public.conversations where id = p_conversation) = 'channel' then
    raise exception 'no calls in channels';
  end if;
  insert into public.calls (conversation_id, kind, started_by, e2ee)
  values (p_conversation, p_kind, auth.uid(),
          (select e2e from public.conversations where id = p_conversation))
  returning * into v;
  insert into public.call_participants (call_id, user_id) values (v.id, auth.uid());
  return v;
end $$;

create or replace function public.answer_call(p_call uuid) returns public.calls
language plpgsql security definer set search_path = '' as $$
declare v public.calls;
begin
  update public.calls set status = 'active', answered_at = coalesce(answered_at, now())
   where id = p_call and status in ('ringing', 'active') and public.is_member(conversation_id)
  returning * into v;
  if v.id is null then raise exception 'call not available'; end if;
  insert into public.call_participants (call_id, user_id) values (p_call, auth.uid())
  on conflict (call_id, user_id) do update set left_at = null;
  return v;
end $$;

create or replace function public.end_call(p_call uuid, p_decline boolean default false) returns void
language plpgsql security definer set search_path = '' as $$
declare c public.calls;
begin
  select * into c from public.calls where id = p_call for update;
  if c.id is null or not public.is_member(c.conversation_id) then raise exception 'not allowed'; end if;
  update public.call_participants set left_at = now() where call_id = p_call and user_id = auth.uid();
  if c.status = 'ringing' then
    update public.calls
       set status = case when p_decline then 'declined' when c.started_by = auth.uid() then 'missed' else 'declined' end,
           ended_at = now()
     where id = p_call;
  elsif c.status = 'active'
        and not exists (select 1 from public.call_participants
                         where call_id = p_call and left_at is null) then
    update public.calls set status = 'ended', ended_at = now() where id = p_call;
  end if;
end $$;

-- live RPCs --------------------------------------------------------------------
create or replace function public.create_live(p_title text) returns public.live_streams
language plpgsql security definer set search_path = '' as $$
declare
  v public.live_streams;
  v_tier text;
begin
  select age_tier into v_tier from public.account_private where user_id = auth.uid();
  if v_tier is null then raise exception 'finish onboarding first'; end if;
  if v_tier = 'teen' then raise exception 'LIVE_ADULTS_ONLY'; end if;
  insert into public.live_streams (host_id, title) values (auth.uid(), p_title) returning * into v;
  return v;
end $$;

create or replace function public.end_live(p_live uuid) returns void
language sql security definer set search_path = '' as $$
  update public.live_streams set status = 'ended', ended_at = now()
   where id = p_live and host_id = auth.uid() and status <> 'ended';
$$;

create or replace function public.set_live_slow_mode(p_live uuid, p_seconds integer) returns void
language sql security definer set search_path = '' as $$
  update public.live_streams set chat_slow_mode_seconds = p_seconds
   where id = p_live and host_id = auth.uid();
$$;

revoke execute on function public.start_call(uuid, text) from public, anon;
revoke execute on function public.answer_call(uuid) from public, anon;
revoke execute on function public.end_call(uuid, boolean) from public, anon;
revoke execute on function public.create_live(text) from public, anon;
revoke execute on function public.end_live(uuid) from public, anon;
revoke execute on function public.set_live_slow_mode(uuid, integer) from public, anon;
grant execute on function public.start_call(uuid, text) to authenticated;
grant execute on function public.answer_call(uuid) to authenticated;
grant execute on function public.end_call(uuid, boolean) to authenticated;
grant execute on function public.create_live(text) to authenticated;
grant execute on function public.end_live(uuid) to authenticated;
grant execute on function public.set_live_slow_mode(uuid, integer) to authenticated;

-- realtime ---------------------------------------------------------------------
alter publication supabase_realtime add table
  public.message_keys, public.messages, public.conversation_members,
  public.device_link_requests, public.devices,
  public.calls, public.live_streams, public.live_chat_messages, public.media;
