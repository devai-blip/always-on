import { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { Stack, router } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { postsByIds, type FullPost } from '@/lib/social';
import { useT } from '@/lib/i18n';
import { space, useColors } from '@/lib/theme';
import { PostCard } from '@/components/PostCard';
import { Avatar, Body, Empty, Input, Segmented } from '@/components/ui';

type Tab = 'people' | 'posts' | 'tags';
interface Person { id: string; username: string; display_name: string | null; avatar_path: string | null }

export default function Search() {
  const t = useT();
  const c = useColors();
  const [q, setQ] = useState('');
  const [tab, setTab] = useState<Tab>('people');
  const [people, setPeople] = useState<Person[]>([]);
  const [posts, setPosts] = useState<FullPost[]>([]);
  const [tags, setTags] = useState<{ tag: string; uses: number }[]>([]);
  useEffect(() => { supabase.rpc('trending_hashtags', { p_hours: 72, p_limit: 20 }).then(({ data }) => setTags((data ?? []) as never)); }, []);
  const seq = useRef(0);
  useEffect(() => {
    const mine = ++seq.current; // a slower, older search must not overwrite newer results
    const term = q.trim().replace(/^[@#]/, '');
    if (term.length < 2) { setPeople([]); setPosts([]); return; }
    if (q.trim().startsWith('#')) setTab('tags');
    const h = setTimeout(async () => {
      const [{ data: pp }, { data: ps }, { data: tg }] = await Promise.all([
        supabase.rpc('search_profiles', { p_q: term, p_limit: 20 }),
        supabase.rpc('search_posts', { p_q: term, p_limit: 30 }),
        supabase.from('hashtags').select('tag, post_count').ilike('tag', `${term.toLowerCase()}%`).order('post_count', { ascending: false }).limit(20),
      ]);
      const found = await postsByIds(((ps ?? []) as { id: string }[]).map((p) => p.id));
      if (mine !== seq.current) return;
      setPeople((pp ?? []) as Person[]);
      setPosts(found);
      setTags(((tg ?? []) as { tag: string; post_count: number }[]).map((x) => ({ tag: x.tag, uses: x.post_count })));
    }, 300);
    return () => clearTimeout(h);
  }, [q]);
  const data: unknown[] = tab === 'people' ? people : tab === 'posts' ? posts : tags;
  return (
    <>
      <Stack.Screen options={{ title: t('tabs.search') }} />
      <FlatList
        data={data}
        keyExtractor={(x, i) => String((x as { id?: string; tag?: string }).id ?? (x as { tag: string }).tag ?? i)}
        contentContainerStyle={{ padding: space.lg, gap: space.sm, maxWidth: 720, width: '100%', alignSelf: 'center' }}
        ListHeaderComponent={<View style={{ gap: space.md, marginBottom: space.sm }}>
          <Input value={q} onChangeText={setQ} placeholder={t('search.placeholder')} autoFocus autoCapitalize="none" />
          <Segmented value={tab} onChange={setTab} options={[{ value: 'people', label: t('search.people') }, { value: 'posts', label: t('search.posts') }, { value: 'tags', label: t('search.tags') }]} />
          {!q.trim() ? <Body bold>{t('search.trending')}</Body> : null}
        </View>}
        ListEmptyComponent={q.trim().length >= 2 ? <Empty title={t('search.noResults')} /> : undefined}
        renderItem={({ item }) => {
          if (tab === 'people') { const p = item as Person; return (
            <Pressable onPress={() => router.push(`/u/${p.username}`)} style={{ flexDirection: 'row', gap: space.md, alignItems: 'center', padding: space.sm }}>
              <Avatar path={p.avatar_path} name={p.display_name ?? p.username} />
              <View><Text style={{ color: c.text, fontWeight: '700' }}>{p.display_name ?? p.username}</Text><Text style={{ color: c.textMuted }}>@{p.username}</Text></View>
            </Pressable>); }
          if (tab === 'posts') return <PostCard post={item as FullPost} />;
          const g = item as { tag: string; uses: number };
          return (
            <Pressable onPress={() => router.push(`/tag/${g.tag}`)} style={{ padding: space.md, backgroundColor: c.surface, borderRadius: 12 }}>
              <Text style={{ color: c.text, fontWeight: '700' }}>#{g.tag}</Text><Text style={{ color: c.textMuted }}>{g.uses} post</Text>
            </Pressable>);
        }}
      />
    </>
  );
}
