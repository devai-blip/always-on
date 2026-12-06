import { useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import { useT } from '@/lib/i18n';
import { space, useColors } from '@/lib/theme';
import { Avatar, Button, Empty } from '@/components/ui';

export default function Follows() {
  const { userId, type } = useLocalSearchParams<{ userId: string; type: 'followers' | 'following' }>();
  const t = useT();
  const c = useColors();
  const { session } = useSession();
  const [people, setPeople] = useState<{ id: string; username: string; display_name: string | null; avatar_path: string | null }[]>([]);
  useEffect(() => {
    (async () => {
      const col = type === 'followers' ? 'follower_id' : 'followee_id';
      const other = type === 'followers' ? 'followee_id' : 'follower_id';
      const { data } = await supabase.from('follows').select(col).eq(other, userId).eq('status', 'active').limit(500);
      const ids = (data ?? []).map((x) => (x as Record<string, string>)[col]);
      const { data: ps } = ids.length ? await supabase.from('profiles').select('id, username, display_name, avatar_path').in('id', ids) : { data: [] };
      setPeople((ps ?? []) as never);
    })();
  }, [userId, type]);
  const mine = userId === session?.user.id;
  return (
    <>
      <Stack.Screen options={{ title: type === 'followers' ? t('profile.followers') : t('profile.following') }} />
      <FlatList data={people} keyExtractor={(p) => p.id} ListEmptyComponent={<Empty title={t('common.empty')} />}
        ListHeaderComponent={mine && type === 'followers' ? <Button variant="secondary" title={t('profile.requests')} onPress={() => router.push('/requests')} /> : undefined}
        contentContainerStyle={{ padding: space.lg, gap: space.sm, maxWidth: 720, width: '100%', alignSelf: 'center' }}
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push(`/u/${item.username}`)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.sm }}>
            <Avatar path={item.avatar_path} name={item.display_name ?? item.username} />
            <View style={{ flex: 1 }}><Text style={{ color: c.text, fontWeight: '700' }}>{item.display_name ?? item.username}</Text><Text style={{ color: c.textMuted }}>@{item.username}</Text></View>
            {mine && type === 'followers' ? <Button small variant="ghost" title={t('chat.remove')} onPress={async () => {
              await supabase.from('follows').delete().eq('follower_id', item.id).eq('followee_id', userId);
              setPeople(people.filter((p) => p.id !== item.id));
            }} /> : null}
          </Pressable>
        )} />
    </>
  );
}
