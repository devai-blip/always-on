import { useCallback, useEffect, useState } from 'react';
import { FlatList, RefreshControl, View } from 'react-native';
import { Stack, router, useNavigation } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { supabase } from '@/lib/supabase';
import { postsByIds, type FullPost } from '@/lib/social';
import { useT } from '@/lib/i18n';
import { space, useColors } from '@/lib/theme';
import { PostCard } from '@/components/PostCard';
import { StoriesBar } from '@/components/StoriesBar';
import { Brand, Empty, Gradient, IconButton, Segmented } from '@/components/ui';

export default function Home() {
  const t = useT();
  const c = useColors();
  const nav = useNavigation();
  const [tab, setTab] = useState<'for_you' | 'following'>('for_you');
  const [posts, setPosts] = useState<FullPost[]>([]);
  const [refreshing, setRefreshing] = useState(false);
  const [done, setDone] = useState(false);

  const load = useCallback(async (reset: boolean) => {
    if (reset) { setRefreshing(true); setDone(false); }
    const cur = reset ? [] : posts;
    const { data } = tab === 'for_you'
      ? await supabase.rpc('feed_for_you', { p_kinds: null, p_offset: cur.length, p_limit: 15 })
      : await supabase.rpc('feed_following', { p_kinds: null, p_before: cur.at(-1)?.published_at ?? null, p_limit: 15 });
    const ids = ((data ?? []) as { id: string }[]).map((p) => p.id).filter((id) => !cur.some((p) => p.id === id));
    const more = await postsByIds(ids);
    setPosts(reset ? more : [...cur, ...more]);
    if (ids.length < 10) setDone(true);
    setRefreshing(false);
  }, [tab, posts]);
  useEffect(() => { load(true); }, [tab]);

  useEffect(() => {
    nav.setOptions({
      title: 'Always On',
      headerTitle: () => <Brand size={28} />,
      headerRight: () => (
        <View style={{ flexDirection: 'row', gap: space.md, paddingRight: space.md }}>
          <IconButton label={t('tabs.search')} onPress={() => router.push('/search')} icon={<Ionicons name="search" size={22} color={c.text} />} />
          <IconButton label={t('tabs.live')} onPress={() => router.push('/live')} icon={<Ionicons name="radio" size={22} color={c.live} />} />
          <IconButton label={t('tabs.notifications')} onPress={() => router.push('/notifications')} icon={<Ionicons name="notifications-outline" size={22} color={c.text} />} />
          <IconButton label={t('tabs.create')} onPress={() => router.push('/compose')}
            icon={<Gradient style={{ width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' }}><Ionicons name="add" size={20} color="#1A1203" /></Gradient>} />
        </View>
      ),
    });
  }, [nav, c, t]);

  return (
    <FlatList
      data={posts}
      keyExtractor={(p) => p.id}
      contentContainerStyle={{ padding: space.lg, gap: space.md, maxWidth: 720, width: '100%', alignSelf: 'center' }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => load(true)} tintColor={c.accent} />}
      onEndReached={() => { if (!done && !refreshing) load(false); }}
      onEndReachedThreshold={0.5}
      ListHeaderComponent={
        <View style={{ gap: space.md }}>
          <StoriesBar />
          <Segmented value={tab} onChange={setTab} options={[{ value: 'for_you', label: t('feed.forYou') }, { value: 'following', label: t('feed.following') }]} />
        </View>
      }
      ListEmptyComponent={refreshing ? undefined : <Empty title={t('feed.empty')} />}
      renderItem={({ item }) => <PostCard post={item} onChanged={() => load(true)} />}
    />
  );
}
