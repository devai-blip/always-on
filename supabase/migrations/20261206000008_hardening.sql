-- Always On — column-level write limits, the follow bell, disappearing messages.
-- RLS decides WHICH rows a user may change; these grants decide WHICH columns.

-- conversation membership: members change only their own view settings, never their role
revoke update on public.conversation_members from authenticated, anon;
grant update (last_read_at, last_delivered_at, muted_until, archived, pinned, accepted)
  on public.conversation_members to authenticated;

-- conversations: admins edit name, description and photo; kind, epoch and keys stay server-side
revoke update on public.conversations from authenticated, anon;
grant update (title, description, avatar_path) on public.conversations to authenticated;

-- posts: counters are kept by triggers only
revoke insert, update on public.posts from authenticated, anon;
grant insert (author_id, kind, body, media_id, visibility, reply_to_id, repost_of_id, quote_of_id,
              is_sensitive, comments_enabled, hide_like_count, published_at, title) on public.posts to authenticated;
grant update (body, visibility, is_sensitive, comments_enabled, hide_like_count, title) on public.posts to authenticated;

-- reactions, story reactions (upsert also sets story_id), notifications
revoke update on public.post_likes from authenticated, anon;
grant update (kind) on public.post_likes to authenticated;
revoke update on public.story_views from authenticated, anon;
grant update (story_id, reaction) on public.story_views to authenticated;
revoke update on public.notifications from authenticated, anon;
grant update (read_at) on public.notifications to authenticated;

-- media: the owner may set a custom thumbnail, nothing else
create policy "owner sets thumbnail" on public.media
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());
revoke update on public.media from authenticated, anon;
grant update (custom_poster_path) on public.media to authenticated;

-- follow bell (YouTube-style "notify me"): the follower toggles it, the followee approves requests
create policy "follower toggles bell" on public.follows
  for update to authenticated using (follower_id = auth.uid()) with check (follower_id = auth.uid());
revoke update on public.follows from authenticated, anon;
grant update (status, notify) on public.follows to authenticated;

create or replace function public.follows_update_guard() returns trigger
language plpgsql set search_path = '' as $$
begin
  if current_user not in ('authenticated', 'anon') then return new; end if;
  if new.status is distinct from old.status and (auth.uid() <> old.followee_id or new.status <> 'active') then
    raise exception 'only the followed account can approve a request';
  end if;
  if new.notify is distinct from old.notify and auth.uid() <> old.follower_id then
    raise exception 'only the follower can change notifications';
  end if;
  return new;
end $$;
create trigger follows_update_guard before update on public.follows
  for each row execute function public.follows_update_guard();

-- disappearing messages ---------------------------------------------------------------------
alter table public.conversations add column disappear_seconds integer
  check (disappear_seconds in (86400, 604800, 7776000));

create or replace function public.messages_set_expiry() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s integer;
begin
  select disappear_seconds into s from public.conversations where id = new.conversation_id;
  if s is not null then new.expires_at := now() + make_interval(secs => s); end if;
  return new;
end $$;
create trigger messages_set_expiry before insert on public.messages
  for each row execute function public.messages_set_expiry();

create or replace function public.set_disappearing(p_conversation uuid, p_seconds integer) returns void
language plpgsql security definer set search_path = '' as $$
declare k text;
begin
  select kind into k from public.conversations where id = p_conversation;
  if k is null or not public.is_member(p_conversation) then raise exception 'not a member'; end if;
  if k <> 'direct' and coalesce(public.member_role(p_conversation), '') not in ('owner', 'admin') then
    raise exception 'not an admin';
  end if;
  update public.conversations set disappear_seconds = p_seconds where id = p_conversation;
end $$;
revoke execute on function public.set_disappearing(uuid, integer) from public, anon;
grant execute on function public.set_disappearing(uuid, integer) to authenticated;
revoke execute on function public.messages_set_expiry() from public, anon, authenticated;
revoke execute on function public.follows_update_guard() from public, anon, authenticated;
