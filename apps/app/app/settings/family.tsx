import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import { useT } from '@/lib/i18n';
import { space, useColors } from '@/lib/theme';
import { Body, Button, Card, ErrorText, Input, Notice, Screen } from '@/components/ui';

interface Link { parent_id: string; teen_id: string; status: string; controls: { dm_policy: string; daily_limit_minutes: number; hide_sensitive: boolean };
  parent: { username: string } | null; teen: { username: string } | null }

export default function Family() {
  const t = useT();
  const c = useColors();
  const { session } = useSession();
  const me = session?.user.id;
  const [links, setLinks] = useState<Link[]>([]);
  const [parent, setParent] = useState('');
  const [limit, setLimit] = useState('120');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from('parent_links').select('parent_id, teen_id, status, controls');
    const rows = (data ?? []) as Omit<Link, 'parent' | 'teen'>[];
    const ids = [...new Set(rows.flatMap((r) => [r.parent_id, r.teen_id]))];
    const { data: ps } = ids.length ? await supabase.from('profiles').select('id, username').in('id', ids) : { data: [] };
    const name = (id: string) => ((ps ?? []) as { id: string; username: string }[]).find((x) => x.id === id) ?? null;
    setLinks(rows.map((r) => ({ ...r, parent: name(r.parent_id), teen: name(r.teen_id) })));
  }, []);
  useEffect(() => { load(); }, [load]);
  const run = async (p: PromiseLike<{ error: unknown }>, ok?: string) => {
    setError(null); setNotice(null);
    const { error: e } = await p; if (e) setError(friendlyError(e)); else { if (ok) setNotice(ok); load(); }
  };
  const asTeen = links.filter((l) => l.teen_id === me);
  const asParent = links.filter((l) => l.parent_id === me);
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: t('settings.family') }} />
      <Body muted>{t('settings.parentControlled')}</Body>
      {asTeen.length === 0 ? (
        <Card style={{ gap: space.sm }}>
          <Body bold>{t('settings.requestParent')}</Body>
          <Input value={parent} onChangeText={setParent} placeholder={t('settings.parentUsername')} autoCapitalize="none" />
          <Button small title={t('common.send')} disabled={!parent.trim()} onPress={() => run(supabase.rpc('request_parent_link', { p_parent_username: parent.trim().replace(/^@/, '') }), t('common.done'))} />
        </Card>
      ) : asTeen.map((l) => (
        <Card key={l.parent_id} style={{ gap: space.xs }}>
          <Text style={{ color: c.text }}>@{l.parent?.username} · {l.status}</Text>
          <Body muted>DM: {l.controls.dm_policy} · {l.controls.daily_limit_minutes} m · sensitive: {String(l.controls.hide_sensitive)}</Body>
        </Card>
      ))}
      {asParent.length ? <Body bold>{t('settings.parentRequests')}</Body> : null}
      {asParent.map((l) => (
        <Card key={l.teen_id} style={{ gap: space.sm }}>
          <Text style={{ color: c.text, fontWeight: '700' }}>@{l.teen?.username} · {l.status}</Text>
          {l.status === 'pending' ? (
            <>
              <Input label={t('settings.dailyLimit')} value={limit} onChangeText={setLimit} keyboardType="number-pad" />
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Button small title={t('settings.approve')} onPress={() => run(supabase.rpc('accept_parent_link', {
                  p_teen: l.teen_id, p_controls: { dm_policy: 'following', daily_limit_minutes: Math.max(5, Number(limit) || 120), hide_sensitive: true } }))} />
                <Button small variant="secondary" title={t('profile.decline')} onPress={() => run(supabase.rpc('remove_parent_link', { p_other: l.teen_id }))} />
              </View>
            </>
          ) : <Button small variant="secondary" title={t('chat.remove')} onPress={() => run(supabase.rpc('remove_parent_link', { p_other: l.teen_id }))} />}
        </Card>
      ))}
      {notice ? <Notice>{notice}</Notice> : null}
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
