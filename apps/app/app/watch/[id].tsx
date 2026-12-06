import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, View, useWindowDimensions } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { hlsUrl } from '@/lib/config';
import { follow, postsByIds, toggleSave, unfollow, type FullPost } from '@/lib/social';
import { useSession } from '@/lib/session';
import { useT } from '@/lib/i18n';
import { space } from '@/lib/theme';
import { VideoPlayer } from '@/components/VideoPlayer';
import { PostCard } from '@/components/PostCard';
import { VideoCard } from '@/components/VideoCard';
import { Body, Button, Empty, ErrorText, Input, Loading } from '@/components/ui';

/** Watch page for a long video post: player, subscribe, like/dislike, watch later, comments, up next. */
export default function WatchPage() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useT();
  const { session } = useSession();
  const { width } = useWindowDimensions();
  const [post, setPost] = useState<FullPost | null | undefined>(undefined);
  const [startAt, setStartAt] = useState<number | undefined>(undefined);
  const [subscribed, setSubscribed] = useState(false);
  const [later, setLater] = useState(false);
  const [next, setNext] = useState<FullPost[]>([]);
  const [comments, setComments] = useState<FullPost[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const lastSave = useRef(0);

  const load = useCallback(async () => {
    const [p] = await postsByIds([id]);
    setPost(p ?? null);
    if (!p?.media) return;
    const me = session!.user.id;
    const [{ data: h }, { data: f }, { data: wl }, { data: rec }, { data: cm }] = await Promise.all([
      supabase.from('watch_history').select('position_ms, duration_ms').eq('media_id', p.media.id).maybeSingle(),
      supabase.from('follows').select('status').eq('follower_id', me).eq('followee_id', p.author_id).maybeSingle(),
      supabase.from('bookmarks').select('post_id').eq('user_id', me).eq('post_id', p.id).eq('list', 'watch_later').maybeSingle(),
      supabase.rpc('feed_for_you', { p_kinds: ['long_video'], p_offset: 0, p_limit: 12 }),
      supabase.from('posts').select('id').eq('reply_to_id', p.id).order('created_at').limit(100),
    ]);
    if (h && h.duration_ms && h.position_ms < h.duration_ms - 10_000) setStartAt(h.position_ms);
    setSubscribed(!!f);
    setLater(!!wl);
    setNext(await postsByIds(((rec ?? []) as { id: string }[]).map((x) => x.id).filter((x) => x !== p.id)));
    setComments(await postsByIds((cm ?? []).map((x) => x.id)));
    supabase.rpc('count_view', { p_post: p.id });
  }, [id]);
  useEffect(() => { load(); }, [load]);

  const onProgress = useCallback((pos: number, dur: number) => {
    if (!post?.media || Date.now() - lastSave.current < 10_000) return;
    lastSave.current = Date.now();
    supabase.from('watch_history').upsert({ media_id: post.media.id, position_ms: Math.round(pos), duration_ms: Math.round(dur), updated_at: new Date().toISOString() });
  }, [post?.media?.id]);

  if (post === undefined) return <Loading />;
  const m = post?.media;
  if (!post || !m || m.status !== 'ready' || !m.hls_path) return <Empty title={t('feed.processing')} />;
  const base = (m as { hls_base_url?: string | null }).hls_base_url;
  const wide = width >= 1100;
  const player = (
    <View style={{ gap: space.md }}>
      <VideoPlayer src={hlsUrl(m.hls_path, base)} poster={m.poster_path ? hlsUrl(m.poster_path, base) : undefined} autoPlay startAtMs={startAt}
        onProgress={onProgress} style={{ width: '100%', aspectRatio: (m.height ?? 0) > (m.width ?? 0) ? 9 / 16 : 16 / 9, maxHeight: 760 }} />
      <PostCard post={post} compact onChanged={load} />
      <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
        {post.author_id !== session?.user.id ? (
          <Button small title={subscribed ? t('watch.subscribed') : t('watch.subscribe')} variant={subscribed ? 'secondary' : 'primary'}
            onPress={async () => { try { if (subscribed) await unfollow(post.author_id); else await follow(post.author_id); setSubscribed(!subscribed); } catch (e) { setError(friendlyError(e)); } }} />
        ) : null}
        <Button small variant="secondary" title={later ? `✓ ${t('post.watchLater')}` : t('post.watchLater')}
          onPress={async () => { await toggleSave(post.id, later, 'watch_later'); setLater(!later); }} />
      </View>
      <ErrorText>{error}</ErrorText>
      <Body bold>{t('post.comments')} · {post.comment_count}</Body>
      {post.comments_enabled ? (
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <View style={{ flex: 1 }}><Input value={text} onChangeText={setText} placeholder={t('post.writeComment')} /></View>
          <Button title={t('common.send')} disabled={!text.trim()} onPress={async () => {
            const { error: e } = await supabase.from('posts').insert({ kind: 'text', body: text.trim(), reply_to_id: post.id });
            if (e) setError(friendlyError(e)); else { setText(''); load(); }
          }} />
        </View>
      ) : <Body muted>{t('post.commentsOff')}</Body>}
      {comments.map((c2) => <PostCard key={c2.id} post={c2} compact />)}
    </View>
  );
  return (
    <>
      <Stack.Screen options={{ title: post.title ?? '' }} />
      <FlatList
        data={wide ? [] : next}
        keyExtractor={(x) => x.id}
        contentContainerStyle={{ padding: space.md, gap: space.lg, maxWidth: 1400, width: '100%', alignSelf: 'center' }}
        ListHeaderComponent={wide ? (
          <View style={{ flexDirection: 'row', gap: space.xl }}>
            <View style={{ flex: 3 }}>{player}</View>
            <View style={{ flex: 1.3, gap: space.lg }}>{next.map((n) => <VideoCard key={n.id} post={n} />)}</View>
          </View>
        ) : player}
        renderItem={({ item }) => <VideoCard post={item} />}
      />
      {router ? null : null}
    </>
  );
}
