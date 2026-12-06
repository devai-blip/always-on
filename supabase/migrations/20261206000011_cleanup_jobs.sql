-- Always On — nightly tidy-up after account deletions: empty conversations and unused hashtags.
select cron.schedule('ao-empty-conversations', '23 4 * * *',
  $$ delete from public.conversations c where not exists (select 1 from public.conversation_members m where m.conversation_id = c.id); $$);
select cron.schedule('ao-unused-hashtags', '33 4 * * *',
  $$ update public.hashtags h set post_count = (select count(*) from public.post_hashtags p where p.tag = h.tag);
     delete from public.hashtags h where post_count = 0; $$);
