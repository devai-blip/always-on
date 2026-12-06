import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { Stack, router, useFocusEffect } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { useT } from '@/lib/i18n';
import { radius, space, useColors } from '@/lib/theme';
import { Avatar, Button, Empty, ErrorText, Input } from '@/components/ui';
import type { LiveStream } from '@/lib/types';

export default function LiveList() {
  const t = useT();
  const c = useColors();
  const [items, setItems] = useState<(LiveStream & { host: { username: string; display_name: string | null; avatar_path: string | null } | null })[]>([]);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from('live_streams').select('id, host_id, title, status, viewer_count, created_at, host:profiles!live_streams_host_profile_fk(username, display_name, avatar_path)')
      .eq('status', 'live').order('viewer_count', { ascending: false }).limit(50);
    setItems((data ?? []) as never);
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => {
    const ch = supabase.channel('live-list').on('postgres_changes', { event: '*', schema: 'public', table: 'live_streams' }, () => load()).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [load]);
  return (
    <>
      <Stack.Screen options={{ title: t('tabs.live') }} />
      <FlatList data={items} keyExtractor={(l) => l.id}
        contentContainerStyle={{ padding: space.lg, gap: space.md, maxWidth: 720, width: '100%', alignSelf: 'center' }}
        ListHeaderComponent={<View style={{ gap: space.sm, marginBottom: space.md }}>
          <Input value={title} onChangeText={setTitle} placeholder={t('live.title')} maxLength={120} />
          <Button title={`🔴 ${t('live.start')}`} loading={busy} disabled={!title.trim()} onPress={async () => {
            setBusy(true); setError(null);
            const { data, error: e } = await supabase.rpc('create_live', { p_title: title.trim(), p_transport: 'p2p' });
            setBusy(false);
            if (e) setError(friendlyError(e)); else { setTitle(''); router.push(`/live/${(data as LiveStream).id}`); }
          }} />
          <ErrorText>{error}</ErrorText>
        </View>}
        ListEmptyComponent={<Empty title={t('live.empty')} />}
        renderItem={({ item }) => (
          <Pressable onPress={() => router.push(`/live/${item.id}`)} style={{ backgroundColor: c.surface, borderRadius: radius.lg, padding: space.lg, gap: space.xs, flexDirection: 'row', alignItems: 'center' }}>
            <Avatar path={item.host?.avatar_path} name={item.host?.username} size={48} ring />
            <View style={{ flex: 1, marginLeft: space.md }}>
              <Text style={{ color: c.live, fontWeight: '700', fontSize: 12 }}>● LIVE · {t('live.watching', { n: item.viewer_count })}</Text>
              <Text style={{ color: c.text, fontSize: 17, fontWeight: '600' }}>{item.title}</Text>
              <Text style={{ color: c.textMuted }}>@{item.host?.username}</Text>
            </View>
          </Pressable>
        )} />
    </>
  );
}
