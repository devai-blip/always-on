-- Always On: full social layer — settings & privacy, posts v2 (carousel, reposts,
-- visibility, scheduling, sensitive), comments, reactions, hashtags, bookmarks,
-- watch history, stories, mutes, notifications, reports & moderation, account
-- deletion, family pairing, message requests, group invites, rate limits, search.

create extension if not exists pg_trgm with schema extensions;

-- rate limiting ---------------------------------------------------------------
create table public.rate_events (
  user_id uuid not null references auth.users(id) on delete cascade,
  action text not null,
  created_at timestamptz not null default now()
);
create index on public.rate_events (user_id, action, created_at desc);
alter table public.rate_events enable row level security; -- internal only

create or replace function public.hit_rate_limit(p_action text, p_limit integer, p_window interval)
returns void language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if auth.uid() is null then return; end if;
  select count(*) into n from public.rate_events
   where user_id = auth.uid() and action = p_action and created_at > now() - p_window;
  if n >= p_limit then raise exception 'RATE_LIMITED:%', p_action; end if;
  insert into public.rate_events (user_id, action) values (auth.uid(), p_action);
end $$;
revoke execute on function public.hit_rate_limit(text, integer, interval) from public, anon, authenticated;

-- settings & privacy ------------------------------------------------------------
create table public.profile_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  dm_policy text not null default 'everyone' check (dm_policy in ('everyone', 'following', 'nobody')),
  comment_policy text not null default 'everyone' check (comment_policy in ('everyone', 'following', 'nobody')),
  mention_policy text not null default 'everyone' check (mention_policy in ('everyone', 'following', 'nobody')),
  call_policy text not null default 'everyone' check (call_policy in ('everyone', 'following', 'nobody')),
  show_last_seen boolean not null default true,
  read_receipts boolean not null default true,
  hide_sensitive boolean not null default true,
  hidden_words text[] not null default '{}',
  notify jsonb not null default '{"like":true,"comment":true,"follow":true,"mention":true,"message":true,"call":true,"live":true}',
  daily_limit_minutes integer check (daily_limit_minutes between 5 and 1440),
  theme text not null default 'dark' check (theme in ('dark', 'light', 'system')),
  language text not null default 'id' check (language in ('id', 'en')),
  updated_at timestamptz not null default now()
);
create trigger profile_settings_updated before update on public.profile_settings
  for each row execute function public.set_updated_at();
alter table public.profile_settings enable row level security;
create policy "own settings" on public.profile_settings
  for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.settings_of(p_user uuid) returns public.profile_settings
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select s from public.profile_settings s where s.user_id = p_user),
    row(p_user, 'everyone', 'everyone', 'everyone', 'everyone', true, true, true, '{}'::text[],
        '{"like":true,"comment":true,"follow":true,"mention":true,"message":true,"call":true,"live":true}'::jsonb,
        null, 'dark', 'id', now())::public.profile_settings);
$$;

create or replace function public.follows_user(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.follows where follower_id = a and followee_id = b and status = 'active');
$$;

-- policy check: may `actor` do something that `owner` restricted with `policy`?
create or replace function public.policy_allows(p_policy text, p_owner uuid, p_actor uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_owner = p_actor or case p_policy
    when 'everyone' then true
    when 'following' then public.follows_user(p_owner, p_actor)
    else false end;
$$;

alter table public.profiles
  add column last_seen_at timestamptz,
  add column banner_path text,
  add column links text[] not null default '{}',
  add column is_verified boolean not null default false,
  add column suspended_until timestamptz;
revoke update on public.profiles from authenticated;
grant update (username, display_name, bio, avatar_path, banner_path, links, is_private, last_seen_at) on public.profiles to authenticated;

-- last seen respects the owner's setting
create or replace function public.last_seen(p_user uuid) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select case when (public.settings_of(p_user)).show_last_seen then (select last_seen_at from public.profiles where id = p_user) end;
$$;

-- admins & suspension -----------------------------------------------------------
create table public.admins (user_id uuid primary key references auth.users(id) on delete cascade);
alter table public.admins enable row level security;
create policy "admins see admins" on public.admins for select to authenticated using (user_id = auth.uid());
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;
create or replace function public.is_suspended(p_user uuid default auth.uid()) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select suspended_until > now() from public.profiles where id = p_user), false);
$$;

-- images (photos, avatars, banners, thumbnails, story images) --------------------
insert into storage.buckets (id, name, public, allowed_mime_types)
values ('images', 'images', true, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;
create policy "upload own images" on storage.objects for insert to authenticated
  with check (bucket_id = 'images' and (storage.foldername(name))[1] = auth.uid()::text and not public.is_suspended());
create policy "delete own images" on storage.objects for delete to authenticated
  using (bucket_id = 'images' and (storage.foldername(name))[1] = auth.uid()::text);

-- posts v2 -----------------------------------------------------------------------
alter table public.posts drop constraint posts_kind_check;
alter table public.posts add constraint posts_kind_check
  check (kind in ('text', 'photo', 'short_video', 'long_video', 'repost'));
alter table public.posts drop constraint posts_visibility_check;
alter table public.posts add constraint posts_visibility_check
  check (visibility in ('public', 'followers', 'unlisted', 'private'));
alter table public.posts
  add column repost_of_id uuid references public.posts(id) on delete cascade,
  add column quote_of_id uuid references public.posts(id) on delete set null,
  add column is_sensitive boolean not null default false,
  add column comments_enabled boolean not null default true,
  add column hide_like_count boolean not null default false,
  add column published_at timestamptz not null default now(),
  add column dislike_count integer not null default 0,
  add column repost_count integer not null default 0,
  add column view_count bigint not null default 0,
  add column title text check (char_length(title) <= 120);
create index on public.posts (repost_of_id);
create index on public.posts (published_at desc) where reply_to_id is null and visibility = 'public';
create index posts_body_trgm on public.posts using gin (body extensions.gin_trgm_ops);
create index profiles_username_trgm on public.profiles using gin (username extensions.gin_trgm_ops);
create index profiles_display_trgm on public.profiles using gin (display_name extensions.gin_trgm_ops);
-- one repost per user per post
create unique index posts_one_repost on public.posts (author_id, repost_of_id) where kind = 'repost';

drop policy "posts visible by audience" on public.posts;
create or replace function public.can_see_post(p public.posts) returns boolean
language sql stable security definer set search_path = '' as $$
  select p.author_id = auth.uid()
      or (p.published_at <= now()
          and p.visibility <> 'private'
          and not public.is_suspended(p.author_id)
          and public.can_see_user(auth.uid(), p.author_id)
          and (p.visibility in ('public', 'unlisted') or public.follows_user(auth.uid(), p.author_id)));
$$;
create policy "posts visible by audience" on public.posts
  for select to authenticated using (public.can_see_post(posts));
drop policy "post as self" on public.posts;
create policy "post as self" on public.posts
  for insert to authenticated with check (author_id = auth.uid() and not public.is_suspended());

-- carousel: up to 20 photos/videos per post
create table public.post_media (
  post_id uuid not null references public.posts(id) on delete cascade,
  position smallint not null check (position between 0 and 19),
  image_path text,                                  -- bucket images
  media_id uuid references public.media(id) on delete cascade,
  width integer, height integer,
  alt text check (char_length(alt) <= 500),
  primary key (post_id, position),
  check ((image_path is null) <> (media_id is null))
);
create index on public.post_media (media_id);
alter table public.post_media enable row level security;
create policy "post media follows post" on public.post_media for select to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id));
create policy "author adds media" on public.post_media for insert to authenticated
  with check (exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid())
              and (image_path is null or (storage.foldername(image_path))[1] = auth.uid()::text)
              and (media_id is null or exists (select 1 from public.media m where m.id = media_id and m.owner_id = auth.uid())));
create policy "author removes media" on public.post_media for delete to authenticated
  using (exists (select 1 from public.posts p where p.id = post_id and p.author_id = auth.uid()));

-- comment rules, reposts, counters, rate limits
create or replace function public.posts_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
declare parent public.posts;
begin
  if new.reply_to_id is not null then
    select * into parent from public.posts where id = new.reply_to_id;
    if parent.id is null then raise exception 'post not found'; end if;
    if not parent.comments_enabled and parent.author_id <> new.author_id then raise exception 'COMMENTS_OFF'; end if;
    if not public.policy_allows((public.settings_of(parent.author_id)).comment_policy, parent.author_id, new.author_id) then
      raise exception 'COMMENTS_RESTRICTED';
    end if;
    if public.is_blocked_between(parent.author_id, new.author_id) then raise exception 'blocked'; end if;
    perform public.hit_rate_limit('comment', 60, interval '1 hour');
  elsif new.repost_of_id is not null then
    new.kind := 'repost';
    perform public.hit_rate_limit('repost', 100, interval '1 hour');
  else
    perform public.hit_rate_limit('post', 30, interval '1 hour');
  end if;
  return new;
end $$;
create trigger posts_before_insert before insert on public.posts
  for each row execute function public.posts_before_insert();

create or replace function public.posts_counters() returns trigger
language plpgsql security definer set search_path = '' as $$
declare r public.posts := coalesce(new, old);
  d integer := case when tg_op = 'INSERT' then 1 else -1 end;
begin
  if r.reply_to_id is not null then
    update public.posts set comment_count = greatest(comment_count + d, 0) where id = r.reply_to_id;
  end if;
  if r.repost_of_id is not null then
    update public.posts set repost_count = greatest(repost_count + d, 0) where id = r.repost_of_id;
  end if;
  return null;
end $$;
create trigger posts_counters after insert or delete on public.posts
  for each row execute function public.posts_counters();

-- likes become reactions (like / dislike), one per user per post
alter table public.post_likes add column kind text not null default 'like' check (kind in ('like', 'dislike'));
create or replace function public.post_likes_count() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op in ('DELETE', 'UPDATE') then
    update public.posts set like_count = greatest(like_count - (old.kind = 'like')::int, 0),
                            dislike_count = greatest(dislike_count - (old.kind = 'dislike')::int, 0)
     where id = old.post_id;
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    update public.posts set like_count = like_count + (new.kind = 'like')::int,
                            dislike_count = dislike_count + (new.kind = 'dislike')::int
     where id = new.post_id;
  end if;
  return null;
end $$;
drop trigger post_likes_count on public.post_likes;
create trigger post_likes_count after insert or delete or update of kind on public.post_likes
  for each row execute function public.post_likes_count();
create policy "change own reaction" on public.post_likes for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

create or replace function public.count_view(p_post uuid) returns void
language sql security definer set search_path = '' as $$
  update public.posts set view_count = view_count + 1 where id = p_post;
$$;

-- hashtags
create table public.hashtags (tag text primary key check (tag ~ '^[a-z0-9_]{1,64}$'), post_count bigint not null default 0);
create table public.post_hashtags (
  post_id uuid not null references public.posts(id) on delete cascade,
  tag text not null references public.hashtags(tag) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, tag)
);
create index on public.post_hashtags (tag, created_at desc);
alter table public.hashtags enable row level security;
alter table public.post_hashtags enable row level security;
create policy "hashtags readable" on public.hashtags for select to authenticated using (true);
create policy "post hashtags readable" on public.post_hashtags for select to authenticated using (true);

create or replace function public.posts_extract_tags() returns trigger
language plpgsql security definer set search_path = '' as $$
declare t text;
begin
  for t in select distinct lower(m[1]) from regexp_matches(coalesce(new.body, '') || ' ' || coalesce(new.title, ''),
                                                          '#([A-Za-z0-9_]{1,64})', 'g') as m loop
    insert into public.hashtags (tag, post_count) values (t, 1)
      on conflict (tag) do update set post_count = public.hashtags.post_count + 1;
    insert into public.post_hashtags (post_id, tag) values (new.id, t) on conflict do nothing;
  end loop;
  return null;
end $$;
create trigger posts_extract_tags after insert on public.posts
  for each row execute function public.posts_extract_tags();

-- bookmarks, watch later, history ------------------------------------------------
create table public.bookmarks (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  post_id uuid not null references public.posts(id) on delete cascade,
  list text not null default 'saved' check (list in ('saved', 'watch_later')),
  created_at timestamptz not null default now(),
  primary key (user_id, post_id, list)
);
create index on public.bookmarks (post_id);
create table public.watch_history (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  media_id uuid not null references public.media(id) on delete cascade,
  position_ms integer not null default 0,
  duration_ms integer,
  updated_at timestamptz not null default now(),
  primary key (user_id, media_id)
);
create index on public.watch_history (user_id, updated_at desc);
alter table public.bookmarks enable row level security;
alter table public.watch_history enable row level security;
create policy "own bookmarks" on public.bookmarks for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "own history" on public.watch_history for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- stories (24 h) -------------------------------------------------------------------
create table public.close_friends (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  friend_id uuid not null references auth.users(id) on delete cascade,
  primary key (user_id, friend_id)
);
alter table public.close_friends enable row level security;
create policy "own close friends" on public.close_friends for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

create table public.stories (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  image_path text,
  media_id uuid references public.media(id) on delete cascade,
  text text check (char_length(text) <= 500),
  bg_color text check (bg_color ~ '^#[0-9A-Fa-f]{6}$'),
  audience text not null default 'all' check (audience in ('all', 'close_friends')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  check (image_path is not null or media_id is not null or text is not null)
);
alter table public.stories add constraint stories_author_profile_fk foreign key (author_id) references public.profiles(id) on delete cascade;
create index on public.stories (author_id, created_at desc);
create index on public.stories (expires_at);
create table public.story_views (
  story_id uuid not null references public.stories(id) on delete cascade,
  viewer_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  reaction text check (char_length(reaction) <= 16),
  viewed_at timestamptz not null default now(),
  primary key (story_id, viewer_id)
);
alter table public.story_views add constraint story_views_viewer_profile_fk foreign key (viewer_id) references public.profiles(id) on delete cascade;
alter table public.stories enable row level security;
alter table public.story_views enable row level security;
create policy "stories for audience" on public.stories for select to authenticated using (
  author_id = auth.uid()
  or (expires_at > now() and public.can_see_user(auth.uid(), author_id)
      and (audience = 'all' or exists (select 1 from public.close_friends cf where cf.user_id = author_id and cf.friend_id = auth.uid()))));
create policy "post own story" on public.stories for insert to authenticated with check (author_id = auth.uid() and not public.is_suspended());
create policy "delete own story" on public.stories for delete to authenticated using (author_id = auth.uid());
create policy "viewers record views" on public.story_views for insert to authenticated
  with check (viewer_id = auth.uid() and exists (select 1 from public.stories s where s.id = story_id));
create policy "react to story" on public.story_views for update to authenticated using (viewer_id = auth.uid()) with check (viewer_id = auth.uid());
create policy "author sees viewers" on public.story_views for select to authenticated using (
  viewer_id = auth.uid() or exists (select 1 from public.stories s where s.id = story_id and s.author_id = auth.uid()));

-- mutes ----------------------------------------------------------------------------
create table public.mutes (
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  target_id uuid not null references auth.users(id) on delete cascade,
  scope text not null default 'all' check (scope in ('all', 'posts', 'stories')),
  created_at timestamptz not null default now(),
  primary key (user_id, target_id)
);
alter table public.mutes enable row level security;
create policy "own mutes" on public.mutes for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- follows: rate limit
create or replace function public.follows_rate() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.hit_rate_limit('follow', 200, interval '1 hour');
  return new;
end $$;
create trigger follows_rate before insert on public.follows for each row execute function public.follows_rate();

-- notifications ----------------------------------------------------------------------
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  type text not null check (type in ('follow', 'follow_request', 'follow_accept', 'like', 'comment', 'mention',
                                     'repost', 'message', 'call', 'live', 'story_reaction', 'report_update', 'system')),
  actor_id uuid references public.profiles(id) on delete cascade,
  post_id uuid references public.posts(id) on delete cascade,
  conversation_id uuid references public.conversations(id) on delete cascade,
  call_id uuid,
  live_id uuid,
  body text check (char_length(body) <= 300),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.notifications (user_id, created_at desc);
create index on public.notifications (user_id) where read_at is null;
alter table public.notifications enable row level security;
create policy "own notifications" on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "mark own read" on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "clear own" on public.notifications for delete to authenticated using (user_id = auth.uid());

create or replace function public.notify(p_user uuid, p_type text, p_actor uuid, p_post uuid default null,
  p_conversation uuid default null, p_call uuid default null, p_live uuid default null, p_body text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.profile_settings;
begin
  if p_user is null or p_user = p_actor then return; end if;
  if p_actor is not null and (public.is_blocked_between(p_user, p_actor)
      or exists (select 1 from public.mutes where user_id = p_user and target_id = p_actor and scope = 'all')) then
    return;
  end if;
  s := public.settings_of(p_user);
  if coalesce((s.notify ->> (case p_type when 'follow_request' then 'follow' when 'follow_accept' then 'follow'
                                          when 'repost' then 'like' when 'story_reaction' then 'like' else p_type end))::boolean, true) = false then
    return;
  end if;
  insert into public.notifications (user_id, type, actor_id, post_id, conversation_id, call_id, live_id, body)
  values (p_user, p_type, p_actor, p_post, p_conversation, p_call, p_live, p_body);
end $$;
revoke execute on function public.notify(uuid, text, uuid, uuid, uuid, uuid, uuid, text) from public, anon, authenticated;

create or replace function public.notify_follow() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify(new.followee_id, case when new.status = 'pending' then 'follow_request' else 'follow' end, new.follower_id);
  elsif old.status = 'pending' and new.status = 'active' then
    perform public.notify(new.follower_id, 'follow_accept', new.followee_id);
  end if;
  return null;
end $$;
create trigger notify_follow after insert or update of status on public.follows
  for each row execute function public.notify_follow();

create or replace function public.notify_reaction() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.kind = 'like' then
    perform public.notify((select author_id from public.posts where id = new.post_id), 'like', new.user_id, new.post_id);
  end if;
  return null;
end $$;
create trigger notify_reaction after insert on public.post_likes for each row execute function public.notify_reaction();

create or replace function public.notify_post() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  u text;
  target uuid;
begin
  if new.reply_to_id is not null then
    perform public.notify((select author_id from public.posts where id = new.reply_to_id), 'comment', new.author_id, new.reply_to_id, null, null, null, left(new.body, 140));
  end if;
  if new.repost_of_id is not null then
    perform public.notify((select author_id from public.posts where id = new.repost_of_id), 'repost', new.author_id, new.repost_of_id);
  end if;
  for u in select distinct lower(m[1]) from regexp_matches(coalesce(new.body, ''), '@([a-z0-9_.]{3,30})', 'gi') as m loop
    select id into target from public.profiles where username = u;
    if target is not null and public.policy_allows((public.settings_of(target)).mention_policy, target, new.author_id) then
      perform public.notify(target, 'mention', new.author_id, new.id, null, null, null, left(new.body, 140));
    end if;
  end loop;
  return null;
end $$;
create trigger notify_post after insert on public.posts for each row execute function public.notify_post();

-- reports & moderation ----------------------------------------------------------------
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  target_type text not null check (target_type in ('post', 'comment', 'user', 'message', 'live', 'story', 'conversation')),
  target_id uuid not null,
  target_user_id uuid references auth.users(id) on delete set null,
  reason text not null check (reason in ('spam', 'harassment', 'hate', 'violence', 'sexual', 'child_safety',
                                         'self_harm', 'scam', 'impersonation', 'ip', 'other')),
  details text check (char_length(details) <= 2000),
  status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
  action text,
  handled_by uuid references auth.users(id) on delete set null,
  handled_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.reports (status, created_at);
create index on public.reports (target_user_id);
alter table public.reports enable row level security;
create policy "report as self" on public.reports for insert to authenticated with check (reporter_id = auth.uid());
create policy "see own reports or moderate" on public.reports for select to authenticated using (reporter_id = auth.uid() or public.is_admin());

create or replace function public.reports_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.hit_rate_limit('report', 30, interval '1 hour');
  return new;
end $$;
create trigger reports_before_insert before insert on public.reports for each row execute function public.reports_before_insert();

create or replace function public.moderate(p_report uuid, p_action text, p_suspend_days integer default 7) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.reports;
begin
  if not public.is_admin() then raise exception 'not an admin'; end if;
  select * into r from public.reports where id = p_report for update;
  if r.id is null then raise exception 'report not found'; end if;
  if p_action = 'remove_content' then
    if r.target_type in ('post', 'comment') then delete from public.posts where id = r.target_id; end if;
    if r.target_type = 'story' then delete from public.stories where id = r.target_id; end if;
    if r.target_type = 'live' then update public.live_streams set status = 'ended', ended_at = now() where id = r.target_id; end if;
    if r.target_type = 'message' then update public.messages set ciphertext = null, body = null, deleted_at = now() where id = r.target_id; end if;
  elsif p_action = 'suspend_user' then
    update public.profiles set suspended_until = now() + make_interval(days => p_suspend_days) where id = r.target_user_id;
  elsif p_action not in ('dismiss', 'warn') then
    raise exception 'unknown action';
  end if;
  update public.reports set status = case when p_action = 'dismiss' then 'dismissed' else 'actioned' end,
         action = p_action, handled_by = auth.uid(), handled_at = now()
   where target_type = r.target_type and target_id = r.target_id and status = 'open';
  perform public.notify(r.reporter_id, 'report_update', null, null, null, null, null,
    case when p_action = 'dismiss' then 'Laporanmu sudah ditinjau.' else 'Laporanmu sudah ditindak. Terima kasih.' end);
  if p_action in ('warn', 'suspend_user', 'remove_content') and r.target_user_id is not null then
    perform public.notify(r.target_user_id, 'system', null, null, null, null, null,
      case p_action when 'suspend_user' then 'Akunmu dibatasi sementara karena melanggar Pedoman Komunitas.'
                    else 'Kontenmu melanggar Pedoman Komunitas.' end);
  end if;
end $$;

-- account deletion with a 14-day grace period ----------------------------------------
create table public.account_deletions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  requested_at timestamptz not null default now(),
  purge_after timestamptz not null default now() + interval '14 days'
);
alter table public.account_deletions enable row level security;
create policy "own deletion" on public.account_deletions for select to authenticated using (user_id = auth.uid());
create or replace function public.request_account_deletion() returns timestamptz
language sql security definer set search_path = '' as $$
  insert into public.account_deletions (user_id) values (auth.uid())
  on conflict (user_id) do update set requested_at = now(), purge_after = now() + interval '14 days'
  returning purge_after;
$$;
create or replace function public.cancel_account_deletion() returns void
language sql security definer set search_path = '' as $$
  delete from public.account_deletions where user_id = auth.uid();
$$;
-- run by pg_cron (see platform migration)
create or replace function public.purge_deleted_accounts() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  with gone as (delete from auth.users u using public.account_deletions d
                 where d.user_id = u.id and d.purge_after < now() returning u.id)
  select count(*) into n from gone;
  return n;
end $$;
revoke execute on function public.purge_deleted_accounts() from public, anon, authenticated;

-- data export (UU PDP: right of access) --------------------------------------------
create or replace function public.export_my_data() returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'profile', (select to_jsonb(p) from public.profiles p where p.id = auth.uid()),
    'settings', (select to_jsonb(s) from public.profile_settings s where s.user_id = auth.uid()),
    'posts', (select coalesce(jsonb_agg(to_jsonb(x)), '[]') from public.posts x where x.author_id = auth.uid()),
    'following', (select coalesce(jsonb_agg(followee_id), '[]') from public.follows where follower_id = auth.uid()),
    'followers', (select coalesce(jsonb_agg(follower_id), '[]') from public.follows where followee_id = auth.uid()),
    'bookmarks', (select coalesce(jsonb_agg(to_jsonb(b)), '[]') from public.bookmarks b where b.user_id = auth.uid()),
    'devices', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'created_at', created_at)), '[]') from public.devices where user_id = auth.uid()),
    'note', 'Chat terenkripsi end-to-end tidak bisa dibaca server; ekspor chat dari perangkatmu.'
  );
$$;

-- family pairing (PP 17/2025) --------------------------------------------------------
create table public.parent_links (
  parent_id uuid not null references auth.users(id) on delete cascade,
  teen_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'active')),
  controls jsonb not null default '{"dm_policy":"following","daily_limit_minutes":120,"hide_sensitive":true}',
  created_at timestamptz not null default now(),
  primary key (parent_id, teen_id),
  check (parent_id <> teen_id)
);
alter table public.parent_links enable row level security;
create policy "both sides see the link" on public.parent_links for select to authenticated
  using (parent_id = auth.uid() or teen_id = auth.uid());
create or replace function public.request_parent_link(p_parent_username text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_parent uuid;
begin
  select id into v_parent from public.profiles where username = lower(p_parent_username);
  if v_parent is null then raise exception 'user not found'; end if;
  if coalesce((select age_tier from public.account_private where user_id = v_parent), '') <> 'adult' then
    raise exception 'parent must be an adult account';
  end if;
  insert into public.parent_links (parent_id, teen_id) values (v_parent, auth.uid()) on conflict do nothing;
  perform public.notify(v_parent, 'system', auth.uid(), null, null, null, null, 'meminta pendampingan keluarga.');
end $$;
create or replace function public.accept_parent_link(p_teen uuid, p_controls jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.parent_links set status = 'active', controls = coalesce(p_controls, controls)
   where parent_id = auth.uid() and teen_id = p_teen;
  if not found then raise exception 'no such request'; end if;
  insert into public.profile_settings (user_id, dm_policy, daily_limit_minutes, hide_sensitive)
  values (p_teen, coalesce(p_controls ->> 'dm_policy', 'following'), (p_controls ->> 'daily_limit_minutes')::int,
          coalesce((p_controls ->> 'hide_sensitive')::boolean, true))
  on conflict (user_id) do update set dm_policy = excluded.dm_policy, daily_limit_minutes = excluded.daily_limit_minutes,
                                      hide_sensitive = excluded.hide_sensitive;
end $$;
create or replace function public.remove_parent_link(p_other uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.parent_links where (parent_id = auth.uid() and teen_id = p_other)
                                     or (teen_id = auth.uid() and parent_id = p_other
                                         and (select age_tier from public.account_private where user_id = auth.uid()) = 'adult');
$$;
-- a paired teen cannot loosen the controls the parent set
create or replace function public.settings_parent_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
declare c jsonb;
begin
  select controls into c from public.parent_links where teen_id = new.user_id and status = 'active' limit 1;
  if c is not null and auth.uid() = new.user_id then
    if new.dm_policy = 'everyone' and c ->> 'dm_policy' <> 'everyone' then raise exception 'PARENT_CONTROLLED'; end if;
    if coalesce((c ->> 'hide_sensitive')::boolean, false) and not new.hide_sensitive then raise exception 'PARENT_CONTROLLED'; end if;
    if (c ->> 'daily_limit_minutes') is not null and coalesce(new.daily_limit_minutes, 99999) > (c ->> 'daily_limit_minutes')::int then
      raise exception 'PARENT_CONTROLLED';
    end if;
  end if;
  return new;
end $$;
create trigger settings_parent_guard before insert or update on public.profile_settings
  for each row execute function public.settings_parent_guard();

-- message requests & DM / call privacy ---------------------------------------------------
alter table public.conversation_members
  add column accepted boolean not null default true,
  add column last_delivered_at timestamptz;

create or replace function public.get_or_create_direct(p_other uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_key text;
  v_id uuid;
  v_policy text;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_other = auth.uid() then raise exception 'cannot chat with yourself here'; end if;
  if public.is_blocked_between(auth.uid(), p_other) then raise exception 'blocked'; end if;
  if not exists (select 1 from public.profiles where id = p_other and onboarded) then raise exception 'user not found'; end if;
  v_key := least(auth.uid()::text, p_other::text) || ':' || greatest(auth.uid()::text, p_other::text);
  select id into v_id from public.conversations where direct_key = v_key;
  if v_id is not null then return v_id; end if;

  v_policy := (public.settings_of(p_other)).dm_policy;
  if not public.policy_allows(v_policy, p_other, auth.uid()) then raise exception 'DM_NOT_ALLOWED'; end if;
  perform public.hit_rate_limit('new_dm', 50, interval '1 day');
  insert into public.conversations (kind, direct_key, created_by, e2e)
  values ('direct', v_key, auth.uid(), true)
  on conflict (direct_key) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.conversations where direct_key = v_key;
  else
    insert into public.conversation_members (conversation_id, user_id, role, accepted)
    values (v_id, auth.uid(), 'member', true),
           -- someone the recipient does not follow lands in their message requests
           (v_id, p_other, 'member', public.follows_user(p_other, auth.uid()));
  end if;
  return v_id;
end $$;

create or replace function public.accept_message_request(p_conversation uuid) returns void
language sql security definer set search_path = '' as $$
  update public.conversation_members set accepted = true
   where conversation_id = p_conversation and user_id = auth.uid();
$$;

-- group invites & join approval -------------------------------------------------------------
create table public.conversation_invites (
  code text primary key default replace(replace(encode(extensions.gen_random_bytes(9), 'base64'), '/', '_'), '+', '-'),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  created_by uuid references auth.users(id) on delete set null,
  requires_approval boolean not null default false,
  max_uses integer check (max_uses > 0),
  uses integer not null default 0,
  expires_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.conversation_invites (conversation_id);
create table public.join_requests (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
alter table public.conversation_invites enable row level security;
alter table public.join_requests enable row level security;
create policy "admins see invites" on public.conversation_invites for select to authenticated
  using (public.member_role(conversation_id) in ('owner', 'admin'));
create policy "admins revoke invites" on public.conversation_invites for delete to authenticated
  using (public.member_role(conversation_id) in ('owner', 'admin'));
create policy "admins see join requests" on public.join_requests for select to authenticated
  using (user_id = auth.uid() or public.member_role(conversation_id) in ('owner', 'admin'));

create or replace function public.create_invite(p_conversation uuid, p_requires_approval boolean default false,
  p_max_uses integer default null, p_expires_hours integer default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  if coalesce(public.member_role(p_conversation), '') not in ('owner', 'admin') then raise exception 'not an admin'; end if;
  if (select kind from public.conversations where id = p_conversation) = 'direct' then raise exception 'not a group'; end if;
  insert into public.conversation_invites (conversation_id, created_by, requires_approval, max_uses, expires_at)
  values (p_conversation, auth.uid(), p_requires_approval, p_max_uses,
          case when p_expires_hours is null then null else now() + make_interval(hours => p_expires_hours) end)
  returning code into v;
  return v;
end $$;

create or replace function public.invite_preview(p_code text)
returns table (conversation_id uuid, kind text, title text, description text, member_count bigint, requires_approval boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, c.kind, c.title, c.description,
         (select count(*) from public.conversation_members m where m.conversation_id = c.id), i.requires_approval
    from public.conversation_invites i join public.conversations c on c.id = i.conversation_id
   where i.code = p_code and (i.expires_at is null or i.expires_at > now())
     and (i.max_uses is null or i.uses < i.max_uses);
$$;

create or replace function public.join_by_invite(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare i public.conversation_invites;
begin
  select * into i from public.conversation_invites where code = p_code for update;
  if i.code is null or (i.expires_at is not null and i.expires_at < now()) or (i.max_uses is not null and i.uses >= i.max_uses) then
    raise exception 'INVITE_INVALID';
  end if;
  if public.is_member(i.conversation_id) then return 'member'; end if;
  if i.requires_approval then
    insert into public.join_requests (conversation_id, user_id) values (i.conversation_id, auth.uid()) on conflict do nothing;
    return 'requested';
  end if;
  insert into public.conversation_members (conversation_id, user_id, role)
  values (i.conversation_id, auth.uid(),
          case when (select kind from public.conversations where id = i.conversation_id) = 'channel' then 'subscriber' else 'member' end);
  update public.conversation_invites set uses = uses + 1 where code = p_code;
  return 'joined';
end $$;

create or replace function public.decide_join_request(p_conversation uuid, p_user uuid, p_approve boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(public.member_role(p_conversation), '') not in ('owner', 'admin') then raise exception 'not an admin'; end if;
  delete from public.join_requests where conversation_id = p_conversation and user_id = p_user;
  if not found then raise exception 'no such request'; end if;
  if p_approve then
    insert into public.conversation_members (conversation_id, user_id, role)
    values (p_conversation, p_user,
            case when (select kind from public.conversations where id = p_conversation) = 'channel' then 'subscriber' else 'member' end)
    on conflict do nothing;
  end if;
end $$;

create or replace function public.set_member_role(p_conversation uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare mine text := public.member_role(p_conversation);
begin
  if p_role not in ('admin', 'member', 'subscriber', 'owner') then raise exception 'invalid role'; end if;
  if coalesce(mine, '') not in ('owner', 'admin') then raise exception 'not an admin'; end if;
  if p_role = 'owner' and mine <> 'owner' then raise exception 'only the owner can transfer ownership'; end if;
  if (select role from public.conversation_members where conversation_id = p_conversation and user_id = p_user) = 'owner'
     and mine <> 'owner' then raise exception 'cannot change the owner'; end if;
  update public.conversation_members set role = p_role where conversation_id = p_conversation and user_id = p_user;
  if p_role = 'owner' then
    update public.conversation_members set role = 'admin' where conversation_id = p_conversation and user_id = auth.uid();
  end if;
end $$;

-- search & feeds ------------------------------------------------------------------------
create or replace function public.search_profiles(p_q text, p_limit integer default 20)
returns setof public.profiles language sql stable security invoker set search_path = '' as $$
  select * from public.profiles
   where onboarded and (username ilike '%' || p_q || '%' or display_name ilike '%' || p_q || '%')
   order by (username = lower(p_q)) desc, extensions.similarity(coalesce(username, ''), lower(p_q)) desc
   limit least(p_limit, 50);
$$;

create or replace function public.search_posts(p_q text, p_limit integer default 30)
returns setof public.posts language sql stable security invoker set search_path = '' as $$
  select * from public.posts
   where reply_to_id is null and visibility = 'public'
     and (body ilike '%' || p_q || '%' or title ilike '%' || p_q || '%')
   order by published_at desc limit least(p_limit, 100);
$$;

create or replace function public.trending_hashtags(p_hours integer default 24, p_limit integer default 20)
returns table (tag text, uses bigint) language sql stable security definer set search_path = '' as $$
  select tag, count(*) from public.post_hashtags
   where created_at > now() - make_interval(hours => p_hours)
   group by tag order by count(*) desc limit least(p_limit, 50);
$$;

-- "For you": engagement over age, public posts of the last 7 days, minus muted/blocked
create or replace function public.feed_for_you(p_kinds text[] default null, p_offset integer default 0, p_limit integer default 20)
returns setof public.posts language sql stable security invoker set search_path = '' as $$
  select p.* from public.posts p
   where p.reply_to_id is null and p.visibility = 'public' and p.published_at <= now()
     and p.published_at > now() - interval '7 days'
     and (p_kinds is null or p.kind = any (p_kinds))
     and not exists (select 1 from public.mutes m where m.user_id = auth.uid() and m.target_id = p.author_id and m.scope in ('all', 'posts'))
   order by (p.like_count * 2 + p.comment_count * 3 + p.repost_count * 4 + least(p.view_count, 1000) * 0.01 + 1)
            / power(extract(epoch from now() - p.published_at) / 3600 + 2, 1.5) desc
   offset p_offset limit least(p_limit, 50);
$$;

create or replace function public.feed_following(p_kinds text[] default null, p_before timestamptz default null, p_limit integer default 20)
returns setof public.posts language sql stable security invoker set search_path = '' as $$
  select p.* from public.posts p
   where p.reply_to_id is null and p.published_at <= now()
     and (p_before is null or p.published_at < p_before)
     and (p_kinds is null or p.kind = any (p_kinds))
     and (p.author_id = auth.uid() or exists (select 1 from public.follows f
            where f.follower_id = auth.uid() and f.followee_id = p.author_id and f.status = 'active'))
     and not exists (select 1 from public.mutes m where m.user_id = auth.uid() and m.target_id = p.author_id and m.scope in ('all', 'posts'))
   order by p.published_at desc limit least(p_limit, 50);
$$;

create or replace function public.profile_stats(p_user uuid)
returns table (followers bigint, following bigint, posts bigint) language sql stable security definer set search_path = '' as $$
  select (select count(*) from public.follows where followee_id = p_user and status = 'active'),
         (select count(*) from public.follows where follower_id = p_user and status = 'active'),
         (select count(*) from public.posts where author_id = p_user and reply_to_id is null and kind <> 'repost');
$$;

-- execute grants -----------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.count_view(uuid)', 'public.request_account_deletion()', 'public.cancel_account_deletion()',
    'public.export_my_data()', 'public.request_parent_link(text)', 'public.accept_parent_link(uuid, jsonb)',
    'public.remove_parent_link(uuid)', 'public.accept_message_request(uuid)',
    'public.create_invite(uuid, boolean, integer, integer)', 'public.invite_preview(text)', 'public.join_by_invite(text)',
    'public.decide_join_request(uuid, uuid, boolean)', 'public.set_member_role(uuid, uuid, text)',
    'public.search_profiles(text, integer)', 'public.search_posts(text, integer)', 'public.trending_hashtags(integer, integer)',
    'public.feed_for_you(text[], integer, integer)', 'public.feed_following(text[], timestamptz, integer)',
    'public.profile_stats(uuid)', 'public.moderate(uuid, text, integer)', 'public.last_seen(uuid)', 'public.is_admin()']
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
