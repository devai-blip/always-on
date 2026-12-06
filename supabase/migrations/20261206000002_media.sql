-- Always On: video pipeline
-- Client: create_video_upload() -> resumable (tus) upload of the source file to
-- bucket video-src at <user_id>/<media_id>/source -> finish_video_upload().
-- Worker (service role): claim_transcode_job() -> FFmpeg HLS ladder ->
-- upload to bucket video-hls at <user_id>/<media_id>/ -> complete/fail.

create table public.media (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null default 'video' check (kind in ('video', 'image')),
  purpose text not null default 'post' check (purpose in ('post', 'short', 'long', 'live_replay')),
  status text not null default 'uploading'
    check (status in ('uploading', 'queued', 'processing', 'ready', 'failed')),
  source_path text,
  mime text,
  size_bytes bigint check (size_bytes > 0 and size_bytes <= 10737418240), -- 10 GiB hard cap
  hls_path text,     -- master playlist, bucket video-hls
  poster_path text,  -- jpg, bucket video-hls
  duration_ms integer check (duration_ms >= 0),
  width integer,
  height integer,
  renditions jsonb not null default '[]',
  error text,
  ready_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.media (owner_id, created_at desc);
create index on public.media (status) where status in ('queued', 'processing');
create trigger media_updated before update on public.media
  for each row execute function public.set_updated_at();

alter table public.posts
  add constraint posts_media_fk foreign key (media_id) references public.media(id) on delete set null;
create index on public.posts (media_id);

create table public.transcode_jobs (
  id uuid primary key default gen_random_uuid(),
  media_id uuid not null unique references public.media(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued', 'running', 'done', 'failed')),
  attempts integer not null default 0,
  max_attempts integer not null default 3,
  run_after timestamptz not null default now(),
  locked_by text,
  locked_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on public.transcode_jobs (status, run_after);
create trigger transcode_jobs_updated before update on public.transcode_jobs
  for each row execute function public.set_updated_at();

alter table public.media enable row level security;
alter table public.transcode_jobs enable row level security; -- no policies: service role only

create policy "own media" on public.media
  for select to authenticated using (owner_id = auth.uid());
create policy "ready media of visible users" on public.media
  for select to authenticated using (status = 'ready' and public.can_see_user(auth.uid(), owner_id));
create policy "delete own media" on public.media
  for delete to authenticated using (owner_id = auth.uid());

-- client RPCs ------------------------------------------------------------------
create or replace function public.create_video_upload(
  p_size_bytes bigint, p_mime text, p_purpose text default 'post'
) returns public.media
language plpgsql security definer set search_path = '' as $$
declare
  v public.media;
  v_open integer;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if p_mime is null or p_mime !~ '^video/' then raise exception 'unsupported type'; end if;
  -- simple abuse guard: at most 5 unfinished uploads per user
  select count(*) into v_open from public.media
   where owner_id = auth.uid() and status = 'uploading' and created_at > now() - interval '1 day';
  if v_open >= 5 then raise exception 'too many pending uploads'; end if;

  insert into public.media (owner_id, kind, purpose, mime, size_bytes)
  values (auth.uid(), 'video', p_purpose, p_mime, p_size_bytes)
  returning * into v;
  update public.media set source_path = auth.uid()::text || '/' || v.id::text || '/source'
   where id = v.id returning * into v;
  return v;
end $$;

create or replace function public.finish_video_upload(p_media_id uuid) returns public.media
language plpgsql security definer set search_path = '' as $$
declare v public.media;
begin
  update public.media set status = 'queued'
   where id = p_media_id and owner_id = auth.uid() and status = 'uploading'
  returning * into v;
  if v.id is null then raise exception 'media not found or already submitted'; end if;
  -- the source object must exist before we queue work
  if not exists (select 1 from storage.objects o
                  where o.bucket_id = 'video-src' and o.name = v.source_path) then
    update public.media set status = 'uploading' where id = v.id;
    raise exception 'source file not uploaded';
  end if;
  insert into public.transcode_jobs (media_id) values (v.id)
  on conflict (media_id) do update set status = 'queued', run_after = now(), last_error = null;
  return v;
end $$;

-- worker RPCs (service role only) ---------------------------------------------
create or replace function public.claim_transcode_job(p_worker text, p_lease_seconds integer default 1800)
returns table (job_id uuid, media_id uuid, owner_id uuid, source_path text, attempts integer, mime text)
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

  update public.transcode_jobs j
     set status = 'running', attempts = j.attempts + 1, locked_by = p_worker, locked_at = now()
   where j.id = v_job;
  update public.media m set status = 'processing'
   where m.id = (select tj.media_id from public.transcode_jobs tj where tj.id = v_job);

  return query
    select j.id, m.id, m.owner_id, m.source_path, j.attempts, m.mime
      from public.transcode_jobs j join public.media m on m.id = j.media_id
     where j.id = v_job;
end $$;

create or replace function public.complete_transcode_job(
  p_job_id uuid, p_hls_path text, p_poster_path text,
  p_duration_ms integer, p_width integer, p_height integer, p_renditions jsonb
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
         renditions = coalesce(p_renditions, '[]'::jsonb), error = null, ready_at = now()
   where id = v_media;
end $$;

create or replace function public.fail_transcode_job(p_job_id uuid, p_error text, p_permanent boolean default false)
returns void
language plpgsql security definer set search_path = '' as $$
declare j public.transcode_jobs;
begin
  select * into j from public.transcode_jobs where id = p_job_id for update;
  if j.id is null then return; end if;
  if p_permanent or j.attempts >= j.max_attempts then
    update public.transcode_jobs set status = 'failed', last_error = left(p_error, 2000), locked_by = null
     where id = p_job_id;
    update public.media set status = 'failed', error = left(p_error, 500) where id = j.media_id;
  else
    update public.transcode_jobs
       set status = 'queued', last_error = left(p_error, 2000), locked_by = null,
           run_after = now() + make_interval(secs => 60 * power(2, j.attempts)::integer)
     where id = p_job_id;
    update public.media set status = 'queued' where id = j.media_id;
  end if;
end $$;

revoke execute on function public.create_video_upload(bigint, text, text) from public, anon;
revoke execute on function public.finish_video_upload(uuid) from public, anon;
grant execute on function public.create_video_upload(bigint, text, text) to authenticated;
grant execute on function public.finish_video_upload(uuid) to authenticated;

revoke execute on function public.claim_transcode_job(text, integer) from public, anon, authenticated;
revoke execute on function public.complete_transcode_job(uuid, text, text, integer, integer, integer, jsonb) from public, anon, authenticated;
revoke execute on function public.fail_transcode_job(uuid, text, boolean) from public, anon, authenticated;
grant execute on function public.claim_transcode_job(text, integer) to service_role;
grant execute on function public.complete_transcode_job(uuid, text, text, integer, integer, integer, jsonb) to service_role;
grant execute on function public.fail_transcode_job(uuid, text, boolean) to service_role;

-- storage ----------------------------------------------------------------------
-- video-src: private originals. video-hls: public HLS output written by the worker.
insert into storage.buckets (id, name, public, allowed_mime_types)
values ('video-src', 'video-src', false, array['video/*'])
on conflict (id) do nothing;
insert into storage.buckets (id, name, public)
values ('video-hls', 'video-hls', true)
on conflict (id) do nothing;

create policy "upload own video source" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'video-src'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (select 1 from public.media m
                 where m.owner_id = auth.uid() and m.status = 'uploading'
                   and m.source_path = name));
create policy "read own video source" on storage.objects
  for select to authenticated using (
    bucket_id = 'video-src' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "resume own video source" on storage.objects
  for update to authenticated using (
    bucket_id = 'video-src' and (storage.foldername(name))[1] = auth.uid()::text);
