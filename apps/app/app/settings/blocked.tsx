import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { unblock, unmute } from '@/lib/social';
import { useT } from '@/lib/i18n';
import { space, useColors } from '@/lib/theme';
import { Body, Button, Empty, Screen } from '@/components/ui';

type P = { id: string; username: string };

export default function Blocked() {
  const t = useT();
  const c = useColors();
  const [blocked, setBlocked] = useState<P[]>([]);
  const [muted, setMuted] = useState<P[]>([]);
  const load = useCallback(async () => {
    const [{ data: b }, { data: m }] = await Promise.all([
      supabase.from('blocks').select('blocked_id'), supabase.from('mutes').select('target_id'),
    ]);
    const ids = [...(b ?? []).map((x) => x.blocked_id), ...(m ?? []).map((x) => x.target_id)];
    const { data: ps } = ids.length ? await supabase.from('profiles').select('id, username').in('id', ids) : { data: [] };
    const list = (ps ?? []) as P[];
    setBlocked(list.filter((p) => (b ?? []).some((x) => x.blocked_id === p.id)));
    setMuted(list.filter((p) => (m ?? []).some((x) => x.target_id === p.id)));
  }, []);
  useEffect(() => { load(); }, [load]);
  const row = (p: P, label: string, fn: () => Promise<void>) => (
    <View key={label + p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs }}>
      <Text style={{ color: c.text, flex: 1 }}>@{p.username}</Text>
      <Button small variant="secondary" title={label} onPress={async () => { await fn(); load(); }} />
    </View>
  );
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: t('settings.blocked') }} />
      <Body bold>{t('profile.blocked')}</Body>
      {blocked.length ? blocked.map((p) => row(p, t('common.unblock'), () => unblock(p.id))) : <Empty title={t('common.empty')} />}
      <Body bold>{t('common.mute')}</Body>
      {muted.length ? muted.map((p) => row(p, t('common.unmute'), () => unmute(p.id))) : <Empty title={t('common.empty')} />}
    </Screen>
  );
}
