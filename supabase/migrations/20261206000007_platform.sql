-- Always On: platform glue that needs Supabase-only extensions
-- pg_net (push delivery), pg_cron (cleanup jobs), Vault (secrets), Realtime authorization.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

-- push: every new notification is posted to the `push` edge function.
-- Secrets live in Vault: push_url (function URL) and push_secret (shared secret).
create or replace function public.notifications_push() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
begin
  select decrypted_secret into v_url from vault.decrypted_secrets where name = 'push_url';
  select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'push_secret';
  if v_url is null or v_secret is null then return null; end if;
  if not exists (select 1 from public.push_subscriptions where user_id = new.user_id) then return null; end if;
  perform net.http_post(
    url := v_url,
    body := jsonb_build_object('notification_id', new.id),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
    timeout_milliseconds := 5000);
  return null;
end $$;
create trigger notifications_push after insert on public.notifications
  for each row execute function public.notifications_push();

-- cleanup jobs
select cron.schedule('ao-purge-deleted-accounts', '17 3 * * *', $$ select public.purge_deleted_accounts(); $$);
select cron.schedule('ao-expire-stories', '7 * * * *', $$ delete from public.stories where expires_at < now() - interval '1 hour'; $$);
select cron.schedule('ao-expire-messages', '*/10 * * * *',
  $$ update public.messages set ciphertext = null, body = null, deleted_at = now()
      where expires_at < now() and deleted_at is null;
     delete from public.message_keys k using public.messages m where m.id = k.message_id and m.deleted_at is not null; $$);
select cron.schedule('ao-clean-rate-events', '27 * * * *', $$ delete from public.rate_events where created_at < now() - interval '1 day'; $$);
select cron.schedule('ao-clean-link-requests', '37 * * * *', $$ delete from public.device_link_requests where expires_at < now() - interval '1 hour'; $$);
select cron.schedule('ao-clean-prekeys', '47 4 * * *', $$ delete from public.device_prekeys where expires_at < now() - interval '30 days'; $$);
select cron.schedule('ao-old-notifications', '57 4 * * *', $$ delete from public.notifications where created_at < now() - interval '90 days'; $$);

-- Realtime authorization for private channels:
--   call:<call id>        signaling for a call (members of its conversation)
--   live:<live id>        P2P live signaling (anyone who can see the host)
--   typing:<conversation> typing indicators (members)
create policy "ao realtime read" on realtime.messages for select to authenticated using (
  case split_part(realtime.topic(), ':', 1)
    when 'call' then exists (select 1 from public.calls c
                              where c.id::text = split_part(realtime.topic(), ':', 2) and public.is_member(c.conversation_id))
    when 'live' then exists (select 1 from public.live_streams s
                              where s.id::text = split_part(realtime.topic(), ':', 2) and public.can_see_user(auth.uid(), s.host_id))
    when 'typing' then public.is_member(nullif(split_part(realtime.topic(), ':', 2), '')::uuid)
    else false end);
create policy "ao realtime write" on realtime.messages for insert to authenticated with check (
  case split_part(realtime.topic(), ':', 1)
    when 'call' then exists (select 1 from public.calls c
                              where c.id::text = split_part(realtime.topic(), ':', 2) and public.is_member(c.conversation_id))
    when 'live' then exists (select 1 from public.live_streams s
                              where s.id::text = split_part(realtime.topic(), ':', 2) and public.can_see_user(auth.uid(), s.host_id))
    when 'typing' then public.is_member(nullif(split_part(realtime.topic(), ':', 2), '')::uuid)
    else false end);

-- sign-up abuse guard used by the `signup` edge function (service role only)
create table public.signup_attempts (
  ip_hash text not null,
  created_at timestamptz not null default now()
);
create index on public.signup_attempts (ip_hash, created_at desc);
alter table public.signup_attempts enable row level security;
select cron.schedule('ao-clean-signup-attempts', '13 * * * *', $$ delete from public.signup_attempts where created_at < now() - interval '1 day'; $$);
