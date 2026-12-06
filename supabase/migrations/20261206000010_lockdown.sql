-- Always On — function lockdown. Supabase lets anon and signed-in users call every new
-- function through the API by default. Close that for everything the app does not call.

-- internal helpers: only other server functions use them
revoke execute on function public.follows_user(uuid, uuid) from public, anon, authenticated;
revoke execute on function public.policy_allows(text, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.settings_of(uuid) from public, anon, authenticated;

-- trigger functions are never called directly
do $$
declare f text;
begin
  foreach f in array array[
    'public.set_updated_at()', 'public.handle_new_user()', 'public.follows_before_insert()', 'public.post_likes_count()',
    'public.profiles_teen_private()', 'public.devices_freeze_keys()', 'public.messages_after_insert()',
    'public.live_chat_rate_limit()', 'public.posts_before_insert()', 'public.posts_counters()', 'public.posts_extract_tags()',
    'public.follows_rate()', 'public.notify_follow()', 'public.notify_reaction()', 'public.notify_post()',
    'public.reports_before_insert()', 'public.settings_parent_guard()', 'public.members_epoch()',
    'public.messages_before_insert()', 'public.notifications_push()']
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- helpers that row-level security policies call: signed-in users only
do $$
declare f text;
begin
  foreach f in array array[
    'public.can_see_user(uuid, uuid)', 'public.can_see_post(public.posts)', 'public.is_member(uuid, uuid)',
    'public.member_role(uuid)', 'public.is_suspended(uuid)', 'public.is_blocked_between(uuid, uuid)',
    'public.conversation_devices(uuid)', 'public.is_admin()']
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- ...and they only answer questions about the caller, so they cannot be used to map
-- who follows or blocks whom
create or replace function public.is_blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (auth.uid() is null or auth.uid() in (a, b))
     and exists (select 1 from public.blocks
                  where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a));
$$;

create or replace function public.can_see_user(viewer uuid, owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select (auth.uid() is null or viewer = auth.uid())
     and (viewer = owner
      or (not public.is_blocked_between(viewer, owner)
          and (not coalesce((select is_private from public.profiles where id = owner), false)
               or exists (select 1 from public.follows
                           where follower_id = viewer and followee_id = owner and status = 'active'))));
$$;
