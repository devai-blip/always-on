import { useEffect, useState } from 'react';
import { FlatList } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { postsByIds, type FullPost } from '@/lib/social';
import { useT } from '@/lib/i18n';
import { space } from '@/lib/theme';
import { PostCard } from '@/components/PostCard';
import { Empty } from '@/components/ui';

export default function Tag() {
  const { tag } = useLocalSearchParams<{ tag: string }>();
  const t = useT();
  const [posts, setPosts] = useState<FullPost[]>([]);
  useEffect(() => {
    supabase.from('post_hashtags').select('post_id').eq('tag', tag.toLowerCase()).order('created_at', { ascending: false }).limit(60)
      .then(async ({ data }) => setPosts(await postsByIds((data ?? []).map((x) => x.post_id))));
  }, [tag]);
  return (
    <>
      <Stack.Screen options={{ title: `#${tag}` }} />
      <FlatList data={posts} keyExtractor={(p) => p.id} renderItem={({ item }) => <PostCard post={item} />} ListEmptyComponent={<Empty title={t('common.empty')} />}
        contentContainerStyle={{ padding: space.lg, gap: space.md, maxWidth: 720, width: '100%', alignSelf: 'center' }} />
    </>
  );
}
