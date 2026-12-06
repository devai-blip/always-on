-- RLS and RPC tests. Each check raises on failure; the run stops at the first one.
\set QUIET on
\pset tuples_only on
\pset format unaligned
set client_min_messages = warning;

create or replace function pg_temp.as_user(u uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', coalesce(u::text, ''), false);
  if u is null then execute 'set role anon'; else execute 'set role authenticated'; end if;
end $$;

create or replace function pg_temp.expect_error(q text, pattern text default '') returns void
language plpgsql as $$
begin
  begin
    execute q;
  exception when others then
    if pattern <> '' and sqlerrm !~* pattern then
      raise exception 'expected error matching "%" but got "%" for: %', pattern, sqlerrm, q;
    end if;
    return;
  end;
  raise exception 'expected an error but none for: %', q;
end $$;

create or replace function pg_temp.expect_count(q text, n int) returns void language plpgsql as $$
declare c int;
begin
  execute 'select count(*) from (' || q || ') s' into c;
  if c <> n then raise exception 'expected % rows, got % for: %', n, c, q; end if;
end $$;

-- fixtures (as superuser)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'a@test'),
  ('00000000-0000-0000-0000-00000000000b', 'b@test'),
  ('00000000-0000-0000-0000-00000000000c', 'c@test');
\echo '1 profiles + age gate'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.complete_onboarding('alice', 'Alice', '2000-01-01');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.complete_onboarding('budi', 'Budi', (current_date - interval '17 years')::date);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($$select public.complete_onboarding('cici', 'Cici', (current_date - interval '12 years')::date)$$, 'AGE_BELOW_MINIMUM');
reset role;
do $$ begin
  if not (select is_private from public.profiles where username = 'budi') then
    raise exception 'teen should be private by default'; end if;
end $$;
-- the teen cannot re-submit an older birth date, nor make the account public
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.complete_onboarding('budi', 'Budi', '1990-01-01');
select pg_temp.expect_error($$update public.profiles set is_private = false where id = auth.uid()$$, 'TEEN_ACCOUNT_PRIVATE');
reset role;
do $$ begin
  if (select age_tier from public.account_private where user_id = '00000000-0000-0000-0000-00000000000b') <> 'teen' then
    raise exception 'birth date must not change after onboarding'; end if;
end $$;
-- onboard C as adult for later tests
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select public.complete_onboarding('cici', 'Cici', '1995-05-05');
select pg_temp.expect_error($$update public.profiles set onboarded = false where id = auth.uid()$$, 'permission denied');
select pg_temp.expect_count($$select * from public.account_private$$, 1);
select pg_temp.as_user(null);
select pg_temp.expect_error($$select public.complete_onboarding('x', 'x', '2000-01-01')$$, 'permission denied');

\echo '2 identities + devices'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.user_identities (user_id, master_sign_pk) values (auth.uid(), 'MPK_A');
insert into public.devices (id, name, platform, box_pk, sign_pk, cert, identity_version)
values ('10000000-0000-0000-0000-0000000000a1', 'HP Alice', 'android', 'BOX_A1', 'SIG_A1', 'CERT', 1);
select pg_temp.expect_error($$update public.devices set box_pk = 'EVIL' where id = '10000000-0000-0000-0000-0000000000a1'$$, 'immutable');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
insert into public.user_identities (user_id, master_sign_pk) values (auth.uid(), 'MPK_B');
insert into public.devices (id, name, platform, box_pk, sign_pk, cert, identity_version) values
  ('10000000-0000-0000-0000-0000000000b1', 'HP Budi', 'ios', 'BOX_B1', 'SIG_B1', 'CERT', 1),
  ('10000000-0000-0000-0000-0000000000b2', 'Laptop Budi', 'web', 'BOX_B2', 'SIG_B2', 'CERT', 1);
select pg_temp.expect_error($$insert into public.devices (id, user_id, name, platform, box_pk, sign_pk, cert, identity_version)
  values (gen_random_uuid(), '00000000-0000-0000-0000-00000000000a', 'evil', 'web', 'x', 'y', 'z', 1)$$, 'row-level security');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into public.user_identities (user_id, master_sign_pk) values (auth.uid(), 'MPK_C');
insert into public.devices (id, name, platform, box_pk, sign_pk, cert, identity_version)
values ('10000000-0000-0000-0000-0000000000c1', 'HP Cici', 'android', 'BOX_C1', 'SIG_C1', 'CERT', 1);

\echo '3 device link requests are private'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.device_link_requests (eph_pk, device_id, device_name, platform, box_pk, sign_pk)
values ('EPH', gen_random_uuid(), 'Laptop Alice', 'web', 'BOX_A2', 'SIG_A2');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_count($$select * from public.device_link_requests$$, 0);

\echo '4 direct chat + membership'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
create temp table t_conv as select public.get_or_create_direct('00000000-0000-0000-0000-00000000000b') as id;
grant select on t_conv to authenticated;
do $$ begin
  if (select public.get_or_create_direct('00000000-0000-0000-0000-00000000000b')) <> (select id from t_conv) then
    raise exception 'direct chat must be unique'; end if;
end $$;
select pg_temp.expect_count($$select * from public.conversation_devices((select id from t_conv))$$, 3);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_count($$select * from public.conversations$$, 0);
select pg_temp.expect_count($$select * from public.conversation_devices((select id from t_conv))$$, 0);

\echo '5 e2e messages + per-device keys'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.messages (id, conversation_id, sender_id, sender_device_id, kind, ciphertext)
values ('20000000-0000-0000-0000-000000000001', (select id from t_conv), auth.uid(),
        '10000000-0000-0000-0000-0000000000a1', 'e2e', 'CT');
insert into public.message_keys (message_id, device_id, recipient_id, conversation_id, wrapper_device_id, wrapped)
select '20000000-0000-0000-0000-000000000001', d.id, d.user_id, (select id from t_conv),
       '10000000-0000-0000-0000-0000000000a1', 'W_' || d.id
  from public.devices d where d.user_id in ('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b')
   and d.id <> '10000000-0000-0000-0000-0000000000b2';
-- plaintext into an e2e chat is refused
select pg_temp.expect_error($$insert into public.messages (id, conversation_id, sender_id, kind, body)
  values (gen_random_uuid(), (select id from t_conv), auth.uid(), 'text', 'hi')$$, 'row-level security');
-- spoofing another user's device is refused
select pg_temp.expect_error($$insert into public.messages (id, conversation_id, sender_id, sender_device_id, kind, ciphertext)
  values (gen_random_uuid(), (select id from t_conv), auth.uid(), '10000000-0000-0000-0000-0000000000b1', 'e2e', 'CT')$$, 'row-level security');
-- keys for a non-member device are refused
select pg_temp.expect_error($$insert into public.message_keys (message_id, device_id, recipient_id, conversation_id, wrapper_device_id, wrapped)
  values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000000c',
          (select id from t_conv), '10000000-0000-0000-0000-0000000000a1', 'W')$$, 'row-level security');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_count($$select * from public.messages$$, 1);
select pg_temp.expect_count($$select * from public.message_keys$$, 1);  -- only B's own device rows
-- history sync: B wraps A's message for B's second device
insert into public.message_keys (message_id, device_id, recipient_id, conversation_id, wrapper_device_id, wrapped)
values ('20000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-0000000000b2',
        '00000000-0000-0000-0000-00000000000b', (select id from t_conv), '10000000-0000-0000-0000-0000000000b1', 'W_SYNC');
select pg_temp.expect_count($$select * from public.message_keys$$, 2);
select pg_temp.expect_error($$select public.delete_message_for_all('20000000-0000-0000-0000-000000000001')$$, 'not allowed');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_count($$select * from public.messages$$, 0);
select pg_temp.expect_count($$select * from public.message_keys$$, 0);
select pg_temp.expect_error($$insert into public.messages (id, conversation_id, sender_id, sender_device_id, kind, ciphertext)
  values (gen_random_uuid(), (select id from t_conv), auth.uid(), '10000000-0000-0000-0000-0000000000c1', 'e2e', 'CT')$$, 'row-level security');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.delete_message_for_all('20000000-0000-0000-0000-000000000001');
reset role;
select pg_temp.expect_count($$select * from public.message_keys$$, 0);

\echo '6 channels are end-to-end encrypted, only admins post'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
create temp table t_chan as select public.create_group('Info Always On',
  array['00000000-0000-0000-0000-00000000000b','00000000-0000-0000-0000-00000000000c']::uuid[], 'channel') as id;
grant select on t_chan to authenticated;
insert into public.messages (id, conversation_id, sender_id, sender_device_id, kind, ciphertext, sk_key_id, sk_iteration, signature)
values (gen_random_uuid(), (select id from t_chan), auth.uid(), '10000000-0000-0000-0000-0000000000a1', 'group', 'CT', gen_random_uuid(), 0, 'SIG');
select pg_temp.expect_error($$insert into public.messages (id, conversation_id, sender_id, kind, body)
  values (gen_random_uuid(), (select id from t_chan), auth.uid(), 'text', 'plain')$$, 'row-level security');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_count($$select * from public.messages where conversation_id = (select id from t_chan)$$, 1);
select pg_temp.expect_error($$insert into public.messages (id, conversation_id, sender_id, sender_device_id, kind, ciphertext)
  values (gen_random_uuid(), (select id from t_chan), auth.uid(), '10000000-0000-0000-0000-0000000000c1', 'group', 'spam')$$, 'row-level security');
-- subscribers may still send hidden key-distribution (pairwise e2e) messages
insert into public.messages (id, conversation_id, sender_id, sender_device_id, kind, ciphertext)
values (gen_random_uuid(), (select id from t_chan), auth.uid(), '10000000-0000-0000-0000-0000000000c1', 'e2e', 'SKDM');
-- removing a member bumps the epoch so senders rotate their keys
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
delete from public.conversation_members where conversation_id = (select id from t_chan) and user_id = '00000000-0000-0000-0000-00000000000c';
do $$ begin
  if (select member_epoch from public.conversations where id = (select id from t_chan)) <> 1 then raise exception 'epoch not bumped'; end if;
end $$;

\echo '7 video pipeline'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
create temp table t_media as select * from public.create_video_upload(50000000, 'video/mp4', 'long');
grant select on t_media to authenticated, service_role;
select pg_temp.expect_error($$select public.create_video_upload(10, 'image/png')$$, 'unsupported');
-- chunked upload (bypasses the 50 MB per-file limit of the free plan)
create temp table t_big as select * from public.create_video_upload(140000000, 'video/mp4', 'long', 3);
grant select on t_big to authenticated;
insert into storage.objects (bucket_id, name) values ('video-src', (select source_path || '.part-00001' from t_big)),
                                                     ('video-src', (select source_path || '.part-00002' from t_big));
select pg_temp.expect_error($$select public.finish_video_upload((select id from t_big))$$, '1 parts missing');
insert into storage.objects (bucket_id, name) values ('video-src', (select source_path || '.part-00003' from t_big));
select public.finish_video_upload((select id from t_big));
select pg_temp.expect_error($$insert into storage.objects (bucket_id, name) values ('video-src', (select source_path || '.evil' from t_big))$$, 'row-level security');
select pg_temp.expect_error($$select public.finish_video_upload((select id from t_media))$$, 'not uploaded');
insert into storage.objects (bucket_id, name) values ('video-src', (select source_path from t_media));
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$insert into storage.objects (bucket_id, name) values ('video-src', '00000000-0000-0000-0000-00000000000a/x/source')$$, 'row-level security');
select pg_temp.expect_error($$select public.finish_video_upload((select id from t_media))$$, 'not found');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.finish_video_upload((select id from t_media));
select pg_temp.expect_error($$select * from public.claim_transcode_job('evil')$$, 'permission denied');
select pg_temp.expect_count($$select * from public.transcode_jobs$$, 0);
reset role; delete from public.transcode_jobs where media_id = (select id from t_big); grant select on t_big to service_role; set role service_role;
create temp table t_job as select * from public.claim_transcode_job('worker-1');
select pg_temp.expect_count($$select * from t_job$$, 1);
select pg_temp.expect_count($$select * from public.claim_transcode_job('worker-2')$$, 0);  -- locked
select public.fail_transcode_job((select job_id from t_job), 'ffmpeg crashed');
do $$ begin
  if (select status from public.transcode_jobs) <> 'queued' then raise exception 'retry expected'; end if;
end $$;
update public.transcode_jobs set run_after = now();
drop table t_job;
create temp table t_job as select * from public.claim_transcode_job('worker-1');
select public.complete_transcode_job((select job_id from t_job), 'a/m/master.m3u8', 'a/m/poster.jpg',
  5000, 1280, 720, '[{"height":720},{"height":480}]', null, 'abcd');
reset role;
do $$ begin
  if (select status from public.media where id = (select id from t_media)) <> 'ready' then raise exception 'media should be ready'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_count($$select * from public.media where status = 'ready'$$, 1);  -- A is public

\echo '8 calls'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
create temp table t_call as select * from public.start_call((select id from t_conv), 'video');
grant select on t_call to authenticated;
select pg_temp.expect_error($$select public.start_call((select id from t_conv), 'voice')$$, 'duplicate key');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_count($$select * from public.calls$$, 0);
select pg_temp.expect_error($$select public.answer_call((select id from t_call))$$, 'not available');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.answer_call((select id from t_call));
select public.end_call((select id from t_call));
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.end_call((select id from t_call));
reset role;
do $$ begin
  if (select status from public.calls) <> 'ended' then raise exception 'call should be ended'; end if;
end $$;

\echo '9 live streams + chat limits'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$select public.create_live('Live remaja')$$, 'LIVE_ADULTS_ONLY');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
create temp table t_live as select * from public.create_live('Live perdana Always On');
grant select on t_live to authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($$insert into public.live_chat_messages (live_id, body) values ((select id from t_live), 'halo')$$, 'row-level security');
reset role;
update public.live_streams set status = 'live', started_at = now();  -- what the webhook does
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
insert into public.live_chat_messages (live_id, body) values ((select id from t_live), 'halo');
select pg_temp.expect_error($$insert into public.live_chat_messages (live_id, body) values ((select id from t_live), 'halo lagi')$$, 'SLOW_DOWN');
select public.end_live((select id from t_live));  -- not the host: no effect
reset role;
do $$ begin
  if (select status from public.live_streams) <> 'live' then raise exception 'only the host may end a live'; end if;
end $$;

reset role;
\echo '10 privacy: message requests, DM policy, comments, mentions, notifications'
-- C sends a DM to A; A does not follow C -> lands in A's requests
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
create temp table t_dm as select public.get_or_create_direct('00000000-0000-0000-0000-00000000000a') as id;
grant select on t_dm to authenticated;
reset role;
do $$ begin
  if (select accepted from public.conversation_members where conversation_id = (select id from t_dm)
        and user_id = '00000000-0000-0000-0000-00000000000a') then raise exception 'should be a message request'; end if;
end $$;
-- A closes DMs: a new sender is refused
insert into auth.users (id, email) values ('00000000-0000-0000-0000-00000000000d', 'd@test');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select public.complete_onboarding('dodi', 'Dodi', '1990-02-02');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.profile_settings (user_id, dm_policy, comment_policy) values (auth.uid(), 'nobody', 'following');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect_error($$select public.get_or_create_direct('00000000-0000-0000-0000-00000000000a')$$, 'DM_NOT_ALLOWED');
-- A posts; D (not followed by A) cannot comment; mention notifies; likes notify
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.posts (kind, body) values ('text', 'Halo #AlwaysOn @dodi');
create temp table t_post as select id from public.posts where body = 'Halo #AlwaysOn @dodi';
grant select on t_post to authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect_error($$insert into public.posts (kind, body, reply_to_id) values ('text', 'hai', (select id from t_post))$$, 'COMMENTS_RESTRICTED');
insert into public.post_likes (post_id) values ((select id from t_post));
select pg_temp.expect_count($$select * from public.notifications where type = 'mention'$$, 1);
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_count($$select * from public.notifications where type = 'like'$$, 1);
select pg_temp.expect_count($$select * from public.hashtags where tag = 'alwayson'$$, 1);
select pg_temp.expect_count($$select * from public.feed_for_you()$$, 1);
update public.post_likes set kind = 'dislike' where post_id = (select id from t_post);  -- not A's like: no effect
reset role;
update public.post_likes set kind = 'dislike' where post_id = (select id from t_post);
do $$ begin
  if (select like_count from public.posts where id = (select id from t_post)) <> 0
     or (select dislike_count from public.posts where id = (select id from t_post)) <> 1 then raise exception 'reaction counters'; end if;
end $$;

\echo '11 private / scheduled posts'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.posts (kind, body, visibility) values ('text', 'rahasia', 'private');
insert into public.posts (kind, body, published_at) values ('text', 'nanti', now() + interval '1 day');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect_count($$select * from public.posts where body in ('rahasia', 'nanti')$$, 0);

\echo '12 reports + moderation'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into public.reports (target_type, target_id, target_user_id, reason) values ('post', (select id from t_post), '00000000-0000-0000-0000-00000000000a', 'spam');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_count($$select * from public.reports$$, 0);
select pg_temp.expect_error($$select public.moderate((select id from public.reports limit 1), 'dismiss')$$, '');
reset role;
insert into public.admins values ('00000000-0000-0000-0000-00000000000c');
create temp table t_rep as select id from public.reports;
grant select on t_rep to authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select public.moderate((select id from t_rep), 'remove_content');
reset role;
do $$ begin
  if exists (select 1 from public.posts where id = (select id from t_post)) then raise exception 'post should be removed'; end if;
  if (select status from public.reports where id = (select id from t_rep)) <> 'actioned' then raise exception 'report status'; end if;
end $$;

\echo '13 group invites + roles'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
create temp table t_grp as select public.create_group('Kelas 12', array[]::uuid[]) as id;
grant select on t_grp to authenticated;
create temp table t_inv as select public.create_invite((select id from t_grp), false) as code;
grant select on t_inv to authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect_error($$select public.create_invite((select id from t_grp))$$, 'not an admin');
do $$ begin if public.join_by_invite((select code from t_inv)) <> 'joined' then raise exception 'join failed'; end if; end $$;
select pg_temp.expect_error($$select public.set_member_role((select id from t_grp), '00000000-0000-0000-0000-00000000000d', 'admin')$$, 'not an admin');

\echo '14 stories audience'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
insert into public.stories (text, audience) values ('teman dekat saja', 'close_friends');
insert into public.stories (text) values ('untuk semua');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect_count($$select * from public.stories$$, 1);

\echo '15 family pairing guard'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select public.request_parent_link('alice');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select public.accept_parent_link('00000000-0000-0000-0000-00000000000b', '{"dm_policy":"following","daily_limit_minutes":60,"hide_sensitive":true}');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$update public.profile_settings set dm_policy = 'everyone' where user_id = auth.uid()$$, 'PARENT_CONTROLLED');

\echo '16 push trigger + realtime authorization'
reset role;
insert into vault.decrypted_secrets values ('push_url', 'https://x.supabase.co/functions/v1/push'), ('push_secret', 's3cret');
insert into public.push_subscriptions (user_id, kind, endpoint) values ('00000000-0000-0000-0000-00000000000a', 'webpush', 'https://push.example/abc');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
insert into public.follows (follower_id, followee_id) values (auth.uid(), '00000000-0000-0000-0000-00000000000a');
reset role;
do $$ begin
  if (select count(*) from net.calls where headers ->> 'x-push-secret' = 's3cret') < 1 then raise exception 'push not dispatched'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select set_config('realtime.topic', 'typing:' || (select id from t_conv)::text, false);
insert into realtime.messages (topic, payload) values ('x', '{}');
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select pg_temp.expect_error($$insert into realtime.messages (topic, payload) values ('x', '{}')$$, 'row-level security');

\echo '18 column-level write limits + disappearing messages'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
-- a member cannot promote themselves
select pg_temp.expect_error($$update public.conversation_members set role = 'owner' where user_id = auth.uid()$$, 'permission denied');
update public.conversation_members set pinned = true where conversation_id = (select id from t_conv) and user_id = auth.uid();
-- an admin cannot change the conversation kind or the key epoch
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a');
select pg_temp.expect_error($$update public.conversations set member_epoch = 0 where id = (select id from t_grp)$$, 'permission denied');
update public.conversations set title = 'Kelas 12 IPA' where id = (select id from t_grp);
-- authors cannot fake counters
select pg_temp.expect_error($$insert into public.posts (kind, body, like_count) values ('text', 'x', 9999)$$, 'permission denied');
select pg_temp.expect_error($$update public.posts set view_count = 1e9 where author_id = auth.uid()$$, 'permission denied');
-- disappearing messages: any member of a direct chat may turn them on; new rows get an expiry
select public.set_disappearing((select id from t_conv), 86400);
reset role;
do $$ begin
  if (select disappear_seconds from public.conversations where id = (select id from t_conv)) <> 86400 then raise exception 'disappear not set'; end if;
end $$;
insert into public.messages (id, conversation_id, sender_id, kind, body) values (gen_random_uuid(), (select id from t_conv), '00000000-0000-0000-0000-00000000000a', 'system', 'x');
do $$ begin
  if exists (select 1 from public.messages where conversation_id = (select id from t_conv) and kind = 'system' and expires_at is null) then
    raise exception 'expiry not stamped'; end if;
end $$;
-- the follow bell: the follower toggles notify, cannot approve themselves; the followee cannot touch notify
insert into public.follows (follower_id, followee_id, status) values ('00000000-0000-0000-0000-00000000000c', '00000000-0000-0000-0000-00000000000b', 'pending')
  on conflict (follower_id, followee_id) do update set status = 'pending';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($$update public.follows set status = 'active' where followee_id = '00000000-0000-0000-0000-00000000000b'$$, 'only the followed account');
update public.follows set notify = true where followee_id = '00000000-0000-0000-0000-00000000000b';
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b');
select pg_temp.expect_error($$update public.follows set notify = false where follower_id = '00000000-0000-0000-0000-00000000000c'$$, 'only the follower');
update public.follows set status = 'active' where follower_id = '00000000-0000-0000-0000-00000000000c';

\echo '19 helper lockdown'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c');
select pg_temp.expect_error($$select public.settings_of('00000000-0000-0000-0000-00000000000b')$$, 'permission denied');
select pg_temp.expect_error($$select public.follows_user('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b')$$, 'permission denied');
do $$ begin
  if public.can_see_user('00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000b') then
    raise exception 'can_see_user answered for someone else'; end if;
end $$;
reset role;

\echo '17 account deletion'
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d');
select public.request_account_deletion();
reset role;
update public.account_deletions set purge_after = now() - interval '1 minute';
do $$ begin
  if public.purge_deleted_accounts() <> 1 then raise exception 'purge failed'; end if;
  if exists (select 1 from public.profiles where id = '00000000-0000-0000-0000-00000000000d') then raise exception 'profile left behind'; end if;
end $$;

reset role;
\echo 'ALL RLS TESTS PASSED'

