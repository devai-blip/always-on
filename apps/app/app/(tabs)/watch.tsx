import { useCallback, useEffect, useState } from 'react';
import { FlatList, View, useWindowDimensions } from 'react-native';
import { router, useNavigation } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { supabase } from '@/lib/supabase';
import { postsByIds, type FullPost } from '@/lib/social';
import { useT } from '@/lib/i18n';
import { space, useColors } from '@/lib/theme';
import { Empty, IconButton, Segmented } from '@/components/ui';
import { VideoCard } from '@/components/VideoCard';

type Tab = 'all' | 'subs' | 'history' | 'later';

/** Long-video home: recommendations, subscriptions, history, watch later. */
export default function Watch() {
  const t = useT();
  const c = useColors();
  const nav = useNavigation();
  const { width } = useWindowDimensions();
  const [tab, setTab] = useState<Tab>('all');
  const [items, setItems] = useState<(FullPost & { progress?: number })[]>([]);
  const [loading, setLoading] = useState(true);
  const cols = width >= 1200 ? 3 : width >= 720 ? 2 : 1;

  useEffect(() => {
    nav.setOptions({ headerRight: () => (
      <View style={{ flexDirection: 'row', gap: space.md, paddingRight: space.md }}>
        <IconButton label={t('tabs.live')} onPress={() => router.push('/live')} icon={<Ionicons name="radio" size={22} color={c.live} />} />
        <IconButton label={t('compose.video')} onPress={() => router.push({ pathname: '/upload', params: { purpose: 'long' } })} icon={<Ionicons name="cloud-upload" size={22} color={c.text} />} />
      </View>
    ) });
  }, [nav, c, t]);

  const load = useCallback(async () => {
    setLoading(true);
    const { data: u } = await supabase.auth.getUser();
    let ids: string[] = [];
    let progress = new Map<string, number>();
    if (tab === 'all') ids = ((await supabase.rpc('feed_for_you', { p_kinds: ['long_video'], p_offset: 0, p_limit: 40 })).data ?? []).map((p: { id: string }) => p.id);
    if (tab === 'subs') ids = ((await supabase.rpc('feed_following', { p_kinds: ['long_video'], p_before: null, p_limit: 40 })).data ?? []).map((p: { id: string }) => p.id);
    if (tab === 'later') ids = ((await supabase.from('bookmarks').select('post_id').eq('user_id', u.user!.id).eq('list', 'watch_later').order('created_at', { ascending: false })).data ?? []).map((b) => b.post_id);
    if (tab === 'history') {
      const { data: h } = await supabase.from('watch_history').select('media_id, position_ms, duration_ms').order('updated_at', { ascending: false }).limit(50);
      const mids = (h ?? []).map((x) => x.media_id);
      const { data: ps } = mids.length ? await supabase.from('posts').select('id, media_id').in('media_id', mids) : { data: [] as { id: string; media_id: string }[] };
      const byMedia = new Map((ps ?? []).map((p) => [p.media_id, p.id]));
      ids = mids.map((m) => byMedia.get(m)).filter(Boolean) as string[];
      progress = new Map((h ?? []).map((x) => [byMedia.get(x.media_id) ?? '', x.duration_ms ? x.position_ms / x.duration_ms : 0]));
    }
    const posts = await postsByIds(ids);
    setItems(posts.map((p) => ({ ...p, progress: progress.get(p.id) })));
    setLoading(false);
  }, [tab]);
  useEffect(() => { load(); }, [load]);

  return (
    <FlatList
      key={cols}
      data={items}
      numColumns={cols}
      keyExtractor={(p) => p.id}
      columnWrapperStyle={cols > 1 ? { gap: space.md } : undefined}
      contentContainerStyle={{ padding: space.lg, gap: space.lg }}
      ListHeaderComponent={<Segmented value={tab} onChange={setTab} options={[
        { value: 'all', label: t('watch.all') }, { value: 'subs', label: t('watch.subscribe') },
        { value: 'history', label: t('watch.history') }, { value: 'later', label: t('watch.later') }]} />}
      ListEmptyComponent={loading ? undefined : <Empty title={t('watch.empty')} />}
      renderItem={({ item }) => <VideoCard post={item} />}
    />
  );
}
