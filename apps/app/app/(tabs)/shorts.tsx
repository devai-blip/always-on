import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { supabase } from '@/lib/supabase';
import { hlsUrl } from '@/lib/config';
import { postsByIds, react, shareLink, type FullPost } from '@/lib/social';
import { useT } from '@/lib/i18n';
import { space, useColors } from '@/lib/theme';
import { VideoPlayer } from '@/components/VideoPlayer';
import { Avatar, Empty, Segmented } from '@/components/ui';

/** Vertical short-video feed: swipe up/down, one video at a time. */
export default function Shorts() {
  const t = useT();
  const c = useColors();
  const { height: winH } = useWindowDimensions();
  // one video per screen: the list measures the space the tab bar leaves free
  const [height, setHeight] = useState(winH);
  const [tab, setTab] = useState<'for_you' | 'following'>('for_you');
  const [items, setItems] = useState<FullPost[]>([]);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    const { data } = tab === 'for_you'
      ? await supabase.rpc('feed_for_you', { p_kinds: ['short_video'], p_offset: 0, p_limit: 30 })
      : await supabase.rpc('feed_following', { p_kinds: ['short_video'], p_before: null, p_limit: 30 });
    setItems((await postsByIds(((data ?? []) as { id: string }[]).map((p) => p.id))).filter((p) => p.media?.status === 'ready'));
    setActive(0);
    setLoading(false);
  }, [tab]);
  useEffect(() => { load(); }, [load]);

  const onView = useRef(({ viewableItems }: { viewableItems: { isViewable: boolean; index?: number | null }[] }) => {
    const v = viewableItems.find((x) => x.isViewable);
    if (v?.index != null) setActive(v.index);
  }).current;

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }} onLayout={(e) => setHeight(Math.round(e.nativeEvent.layout.height))}>
      <FlatList
        data={items}
        keyExtractor={(p) => p.id}
        pagingEnabled
        snapToInterval={height}
        decelerationRate="fast"
        showsVerticalScrollIndicator={false}
        onViewableItemsChanged={onView}
        viewabilityConfig={{ itemVisiblePercentThreshold: 70 }}
        getItemLayout={(_, i) => ({ length: height, offset: height * i, index: i })}
        ListEmptyComponent={loading ? undefined : <View style={{ height, justifyContent: 'center' }}><Empty title={t('shorts.empty')} /></View>}
        renderItem={({ item, index }) => <Short post={item} height={height} active={index === active} />}
      />
      <View style={{ position: 'absolute', top: space.xl, left: 0, right: 0, alignItems: 'center' }}>
        <Segmented value={tab} onChange={setTab} options={[{ value: 'for_you', label: t('feed.forYou') }, { value: 'following', label: t('feed.following') }]} />
      </View>
      <Pressable onPress={() => router.push({ pathname: '/upload', params: { purpose: 'short' } })} accessibilityLabel={t('tabs.create')}
        style={{ position: 'absolute', top: space.xl, right: space.lg }}><Ionicons name="camera" size={28} color="#fff" /></Pressable>
      {c ? null : null}
    </View>
  );
}

function Short({ post, height, active }: { post: FullPost; height: number; active: boolean }) {
  const t = useT();
  const [p, setP] = useState(post);
  const m = p.media!;
  useEffect(() => { if (active) supabase.rpc('count_view', { p_post: p.id }); }, [active]);
  const like = async () => {
    const cur = p.my_reaction;
    setP({ ...p, my_reaction: cur === 'like' ? null : 'like', like_count: p.like_count + (cur === 'like' ? -1 : 1) });
    await react(p.id, 'like', cur);
  };
  return (
    <View style={{ height, justifyContent: 'center', backgroundColor: '#000' }}>
      {active ? (
        <VideoPlayer src={hlsUrl(m.hls_path!, (m as { hls_base_url?: string | null }).hls_base_url)} autoPlay loop contentFit="cover" controls={false}
          style={{ width: '100%', height, maxWidth: 520, alignSelf: 'center' }} />
      ) : <View style={{ height }} />}
      <View style={{ position: 'absolute', right: space.md, bottom: space.xxl * 2, alignItems: 'center', gap: space.lg }}>
        <Pressable onPress={() => router.push(`/u/${p.author?.username}`)}><Avatar path={p.author?.avatar_path} name={p.author?.username} size={44} ring /></Pressable>
        <Side icon={p.my_reaction === 'like' ? 'heart' : 'heart-outline'} n={p.like_count} label={t('post.like')} onPress={like} on={p.my_reaction === 'like'} />
        <Side icon="chatbubble-ellipses" n={p.comment_count} label={t('post.comment')} onPress={() => router.push(`/post/${p.id}`)} />
        <Side icon="arrow-redo" label={t('common.share')} onPress={() => shareLink(`/post/${p.id}`)} />
      </View>
      <View style={{ position: 'absolute', left: space.lg, right: 90, bottom: space.xxl }}>
        <Text style={{ color: '#fff', fontWeight: '700' }}>@{p.author?.username}</Text>
        {p.body ? <Text style={{ color: '#fff' }} numberOfLines={3}>{p.body}</Text> : null}
      </View>
    </View>
  );
}

function Side({ icon, n, label, onPress, on }: { icon: keyof typeof Ionicons.glyphMap; n?: number; label: string; onPress: () => void; on?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityLabel={label} style={{ alignItems: 'center' }}>
      <Ionicons name={icon} size={32} color={on ? '#FF4D6D' : '#fff'} />
      {n !== undefined ? <Text style={{ color: '#fff', fontSize: 12 }}>{n}</Text> : null}
    </Pressable>
  );
}
