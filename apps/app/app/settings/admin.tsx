import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Stack, router } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { useT, timeAgo } from '@/lib/i18n';
import { useSettings } from '@/lib/settings';
import { space, useColors } from '@/lib/theme';
import { Body, Button, Card, Empty, ErrorText, Screen } from '@/components/ui';

interface Report { id: string; target_type: string; target_id: string; target_user_id: string | null; reason: string; details: string | null; created_at: string }

export default function Admin() {
  const t = useT();
  const c = useColors();
  const { settings } = useSettings();
  const [items, setItems] = useState<Report[]>([]);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data, error: e } = await supabase.from('reports').select('*').eq('status', 'open').order('created_at').limit(100);
    if (e) setError(friendlyError(e)); else setItems((data ?? []) as Report[]);
  }, []);
  useEffect(() => { load(); }, [load]);
  const act = async (r: Report, action: string) => {
    const { error: e } = await supabase.rpc('moderate', { p_report: r.id, p_action: action, p_suspend_days: 7 });
    if (e) setError(friendlyError(e)); else load();
  };
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: t('admin.queue') }} />
      <ErrorText>{error}</ErrorText>
      {!items.length ? <Empty title={t('common.empty')} /> : null}
      {items.map((r) => (
        <Card key={r.id} style={{ gap: space.sm }}>
          <Text style={{ color: r.reason === 'child_safety' ? c.danger : c.text, fontWeight: '700' }}>{r.reason} · {r.target_type} · {timeAgo(r.created_at, settings.language)}</Text>
          {r.details ? <Body>{r.details}</Body> : null}
          {r.target_type === 'post' ? <Button small variant="ghost" title="Buka post" onPress={() => router.push(`/post/${r.target_id}`)} /> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm }}>
            <Button small variant="secondary" title={t('admin.dismiss')} onPress={() => act(r, 'dismiss')} />
            <Button small variant="secondary" title={t('admin.warn')} onPress={() => act(r, 'warn')} />
            <Button small variant="danger" title={t('admin.remove')} onPress={() => act(r, 'remove_content')} />
            <Button small variant="danger" title={t('admin.suspend')} onPress={() => act(r, 'suspend_user')} />
          </View>
        </Card>
      ))}
    </Screen>
  );
}
