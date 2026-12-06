-- Always On: core (profiles, age gate, follows, blocks, posts)
-- Access rules: Postgres row level security on every table. Functions that
-- must cross RLS are security definer with an empty search_path.

create extension if not exists pgcrypto;

-- updated_at helper -----------------------------------------------------------
create or replace function public.set_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- profiles ---------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text unique check (username ~ '^[a-z0-9_.]{3,30}$'),
  display_name text check (char_length(display_name) <= 60),
  bio text check (char_length(bio) <= 300),
  avatar_path text,
  is_private boolean not null default false,
  onboarded boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger profiles_updated before update on public.profiles
  for each row execute function public.set_updated_at();

-- private account data: only the owner can read it
create table public.account_private (
  user_id uuid primary key references auth.users(id) on delete cascade,
  birth_date date not null,
  age_tier text not null check (age_tier in ('teen', 'adult')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger account_private_updated before update on public.account_private
  for each row execute function public.set_updated_at();

-- a profile row exists for every auth user (filled in during onboarding)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id) values (new.id) on conflict do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- onboarding: PP 17/2025 (PP Tunas) age gate. Under 16: refused.
-- 16-17: teen tier, private by default.
create or replace function public.complete_onboarding(
  p_username text, p_display_name text, p_birth_date date
) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  v_age int;
  v_tier text;
  v_profile public.profiles;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_birth_date is null or p_birth_date > current_date then
    raise exception 'invalid birth date';
  end if;
  -- the birth date is set once; later calls cannot move it to escape age rules
  select coalesce((select birth_date from public.account_private where user_id = auth.uid()), p_birth_date)
    into p_birth_date;
  v_age := extract(year from age(current_date, p_birth_date));
  if v_age < 16 then
    raise exception 'AGE_BELOW_MINIMUM' using hint = 'Always On is for users aged 16 and over';
  end if;
  v_tier := case when v_age < 18 then 'teen' else 'adult' end;

  insert into public.account_private (user_id, birth_date, age_tier)
  values (auth.uid(), p_birth_date, v_tier)
  on conflict (user_id) do update set age_tier = excluded.age_tier;

  update public.profiles
     set username = lower(p_username),
         display_name = p_display_name,
         is_private = case when v_tier = 'teen' then true else is_private end,
         onboarded = true
   where id = auth.uid()
  returning * into v_profile;
  return v_profile;
end $$;

-- blocks -----------------------------------------------------------------------
create table public.blocks (
  blocker_id uuid not null references auth.users(id) on delete cascade,
  blocked_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);
create index on public.blocks (blocked_id);

create or replace function public.is_blocked_between(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.blocks
     where (blocker_id = a and blocked_id = b) or (blocker_id = b and blocked_id = a)
  );
$$;

-- follows ----------------------------------------------------------------------
create table public.follows (
  follower_id uuid not null references auth.users(id) on delete cascade,
  followee_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'pending')),
  notify boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (follower_id, followee_id),
  check (follower_id <> followee_id)
);
create index on public.follows (followee_id, status);

-- private accounts get a pending follow; blocked pairs cannot follow
create or replace function public.follows_before_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.is_blocked_between(new.follower_id, new.followee_id) then
    raise exception 'blocked';
  end if;
  select case when p.is_private then 'pending' else 'active' end
    into new.status from public.profiles p where p.id = new.followee_id;
  return new;
end $$;
create trigger follows_before_insert before insert on public.follows
  for each row execute function public.follows_before_insert();

create or replace function public.can_see_user(viewer uuid, owner uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select viewer = owner
      or (not public.is_blocked_between(viewer, owner)
          and (not coalesce((select is_private from public.profiles where id = owner), false)
               or exists (select 1 from public.follows
                           where follower_id = viewer and followee_id = owner and status = 'active')));
$$;

-- posts (feed home for photos, text, short and long videos) ---------------------
create table public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('text', 'photo', 'short_video', 'long_video')),
  body text check (char_length(body) <= 5000),
  media_id uuid, -- fk added in the media migration
  visibility text not null default 'public' check (visibility in ('public', 'followers')),
  reply_to_id uuid references public.posts(id) on delete cascade,
  like_count integer not null default 0,
  comment_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- second FK to profiles so the API can embed the author's profile
alter table public.posts add constraint posts_author_profile_fk
  foreign key (author_id) references public.profiles(id) on delete cascade;
create index on public.posts (author_id, created_at desc);
create index on public.posts (created_at desc) where reply_to_id is null;
create index on public.posts (reply_to_id, created_at);
create trigger posts_updated before update on public.posts
  for each row execute function public.set_updated_at();

create table public.post_likes (
  post_id uuid not null references public.posts(id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);
create index on public.post_likes (user_id);

create or replace function public.post_likes_count() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.posts set like_count = like_count + 1 where id = new.post_id;
  else
    update public.posts set like_count = greatest(like_count - 1, 0) where id = old.post_id;
  end if;
  return null;
end $$;
create trigger post_likes_count after insert or delete on public.post_likes
  for each row execute function public.post_likes_count();

-- RLS --------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.account_private enable row level security;
alter table public.blocks enable row level security;
alter table public.follows enable row level security;
alter table public.posts enable row level security;
alter table public.post_likes enable row level security;

create policy "profiles readable by signed-in users" on public.profiles
  for select to authenticated using (true);
create policy "profiles updatable by owner" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "own private data" on public.account_private
  for select to authenticated using (user_id = auth.uid());

create policy "own blocks" on public.blocks
  for all to authenticated using (blocker_id = auth.uid()) with check (blocker_id = auth.uid());

create policy "follows visible to both sides" on public.follows
  for select to authenticated using (follower_id = auth.uid() or followee_id = auth.uid()
    or (status = 'active' and public.can_see_user(auth.uid(), followee_id)));
create policy "follow as self" on public.follows
  for insert to authenticated with check (follower_id = auth.uid());
create policy "unfollow or remove follower" on public.follows
  for delete to authenticated using (follower_id = auth.uid() or followee_id = auth.uid());
create policy "approve follow request" on public.follows
  for update to authenticated using (followee_id = auth.uid()) with check (followee_id = auth.uid());

create policy "posts visible by audience" on public.posts
  for select to authenticated using (
    author_id = auth.uid()
    or (public.can_see_user(auth.uid(), author_id)
        and (visibility = 'public'
             or exists (select 1 from public.follows f
                         where f.follower_id = auth.uid() and f.followee_id = author_id and f.status = 'active'))));
create policy "post as self" on public.posts
  for insert to authenticated with check (author_id = auth.uid());
create policy "edit own post" on public.posts
  for update to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid());
create policy "delete own post" on public.posts
  for delete to authenticated using (author_id = auth.uid());

create policy "likes readable" on public.post_likes
  for select to authenticated using (true);
create policy "like as self" on public.post_likes
  for insert to authenticated with check (
    user_id = auth.uid() and exists (select 1 from public.posts p where p.id = post_id));
create policy "unlike own" on public.post_likes
  for delete to authenticated using (user_id = auth.uid());

revoke execute on function public.complete_onboarding(text, text, date) from public, anon;
grant execute on function public.complete_onboarding(text, text, date) to authenticated;

-- profile columns a user may change directly (onboarded/age flow only via RPC)
revoke update on public.profiles from authenticated, anon;
grant update (username, display_name, bio, avatar_path, is_private) on public.profiles to authenticated;

-- PP 17/2025: accounts of users aged 16-17 stay private
create or replace function public.profiles_teen_private() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.is_private = false and exists (
    select 1 from public.account_private where user_id = new.id and age_tier = 'teen'
      and birth_date > current_date - interval '18 years') then
    raise exception 'TEEN_ACCOUNT_PRIVATE';
  end if;
  return new;
end $$;
create trigger profiles_teen_private before update of is_private on public.profiles
  for each row execute function public.profiles_teen_private();
