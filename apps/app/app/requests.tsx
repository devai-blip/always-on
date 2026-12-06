import { useCallback, useState } from 'react';
import { FlatList, Text, View } from 'react-native';
import { Stack, useFocusEffect } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import { useT } from '@/lib/i18n';
import { space, useColors } from '@/lib/theme';
import { Avatar, Button, Empty } from '@/components/ui';

export default function Requests() {
  const t = useT();
  const c = useColors();
  const { session } = useSession();
  const [rows, setRows] = useState<{ follower_id: string; p: { username: string; display_name: string | null; avatar_path: string | null } | null }[]>([]);
  const load = useCallback(async () => {
    const { data } = await supabase.from('follows').select('follower_id').eq('followee_id', session!.user.id).eq('status', 'pending');
    const ids = (data ?? []).map((x) => x.follower_id);
    const { data: ps } = ids.length ? await supabase.from('profiles').select('id, username, display_name, avatar_path').in('id', ids) : { data: [] };
    setRows(ids.map((id) => ({ follower_id: id, p: (ps ?? []).find((x: { id: string }) => x.id === id) ?? null })));
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  return (
    <>
      <Stack.Screen options={{ title: t('profile.requests') }} />
      <FlatList data={rows} keyExtractor={(r) => r.follower_id} ListEmptyComponent={<Empty title={t('common.empty')} />}
        contentContainerStyle={{ padding: space.lg, gap: space.sm, maxWidth: 720, width: '100%', alignSelf: 'center' }}
        renderItem={({ item }) => (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <Avatar path={item.p?.avatar_path} name={item.p?.username} />
            <Text style={{ color: c.text, flex: 1, fontWeight: '600' }}>@{item.p?.username}</Text>
            <Button small title={t('profile.accept')} onPress={async () => {
              await supabase.from('follows').update({ status: 'active' }).eq('follower_id', item.follower_id).eq('followee_id', session!.user.id); load();
            }} />
            <Button small variant="secondary" title={t('profile.decline')} onPress={async () => {
              await supabase.from('follows').delete().eq('follower_id', item.follower_id).eq('followee_id', session!.user.id); load();
            }} />
          </View>
        )} />
    </>
  );
}
