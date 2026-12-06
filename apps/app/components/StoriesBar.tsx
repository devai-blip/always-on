import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import { useT } from '@/lib/i18n';
import { space, useColors } from '@/lib/theme';
import { Avatar, Gradient } from './ui';

interface Row { author_id: string; author: { username: string; display_name: string | null; avatar_path: string | null } | null }

export function StoriesBar() {
  const { session, profile } = useSession();
  const c = useColors();
  const t = useT();
  const [authors, setAuthors] = useState<Row[]>([]);
  const [seen, setSeen] = useState<Set<string>>(new Set());
  useFocusEffect(useCallback(() => {
    (async () => {
      const { data } = await supabase.from('stories').select('id, author_id, author:profiles!stories_author_profile_fk(username, display_name, avatar_path)')
        .gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(200);
      const rows = (data ?? []) as unknown as (Row & { id: string })[];
      const { data: views } = rows.length
        ? await supabase.from('story_views').select('story_id').eq('viewer_id', session!.user.id).in('story_id', rows.map((r) => r.id))
        : { data: [] as { story_id: string }[] };
      const viewed = new Set((views ?? []).map((v) => v.story_id));
      const byAuthor = new Map<string, Row>();
      const unseenAuthors = new Set<string>();
      for (const r of rows) { if (!byAuthor.has(r.author_id)) byAuthor.set(r.author_id, r); if (!viewed.has(r.id)) unseenAuthors.add(r.author_id); }
      setAuthors([...byAuthor.values()].filter((r) => r.author_id !== session?.user.id));
      setSeen(new Set([...byAuthor.keys()].filter((a) => !unseenAuthors.has(a))));
    })();
  }, [session?.user.id]));
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.md, paddingVertical: space.sm }}>
      <Pressable onPress={() => router.push(`/story/${session?.user.id}`)} onLongPress={() => router.push('/story/new')} style={{ alignItems: 'center', gap: 4, width: 68 }}
        accessibilityLabel={t('story.yours')}>
        <View>
          <Avatar path={profile?.avatar_path} name={profile?.display_name ?? profile?.username} size={60} />
          <Pressable onPress={() => router.push('/story/new')} accessibilityLabel={t('story.new')}
            style={{ position: 'absolute', right: -2, bottom: -2, borderRadius: 13, borderWidth: 2, borderColor: c.bg, overflow: 'hidden' }}>
            <Gradient style={{ width: 24, height: 24, alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: c.onAccent, fontWeight: '900', marginTop: -1 }}>+</Text>
            </Gradient>
          </Pressable>
        </View>
        <Text style={{ color: c.textMuted, fontSize: 12 }} numberOfLines={1}>{t('story.yours')}</Text>
      </Pressable>
      {authors.map((a) => (
        <Pressable key={a.author_id} onPress={() => router.push(`/story/${a.author_id}`)} style={{ alignItems: 'center', gap: 4, width: 68 }}>
          <Avatar path={a.author?.avatar_path} name={a.author?.display_name ?? a.author?.username} size={64} ring={!seen.has(a.author_id)} />
          <Text style={{ color: c.text, fontSize: 12 }} numberOfLines={1}>{a.author?.username}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}
