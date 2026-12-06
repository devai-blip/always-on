-- Always On — push settings live in Vault, so no dashboard step is needed.
-- The `push` edge function reads them with its service role; clients cannot.
create or replace function public.push_config() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(name, decrypted_secret), '{}'::jsonb)
    from vault.decrypted_secrets
   where name in ('push_secret', 'vapid_public_key', 'vapid_private_key', 'vapid_subject');
$$;
revoke execute on function public.push_config() from public, anon, authenticated;
grant execute on function public.push_config() to service_role;
