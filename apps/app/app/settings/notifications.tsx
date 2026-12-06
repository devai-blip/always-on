import { useEffect, useState } from 'react';
import { Stack } from 'expo-router';
import { friendlyError } from '@/lib/supabase';
import { disablePush, enablePush, pushEnabled, pushSupported } from '@/lib/push';
import { useT, type TKey } from '@/lib/i18n';
import { Body, ErrorText, Screen, ToggleRow } from '@/components/ui';
import { useSettingSaver } from '@/components/SettingsBits';

const TYPES: [string, TKey][] = [['message', 'tabs.chats'], ['call', 'chat.call'], ['like', 'post.like'], ['comment', 'post.comment'],
  ['mention', 'settings.mention'], ['follow', 'profile.followers'], ['live', 'tabs.live']];

export default function NotifSettings() {
  const t = useT();
  const { settings, set, error } = useSettingSaver();
  const [push, setPush] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { pushEnabled().then(setPush); }, []);
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: t('settings.notifications') }} />
      {pushSupported() ? (
        <ToggleRow label={t('notif.enablePush')} value={push} hint={t('notif.pushOn')} onChange={async (v) => {
          setErr(null);
          try { if (v) await enablePush(); else await disablePush(); setPush(v); } catch (e) { setErr(friendlyError(e)); }
        }} />
      ) : <Body muted>{t('notif.pushUnsupported')}</Body>}
      {TYPES.map(([k, label]) => (
        <ToggleRow key={k} label={t(label)} value={settings.notify?.[k] !== false} onChange={(v) => set({ notify: { ...settings.notify, [k]: v } })} />
      ))}
      <ErrorText>{error ?? err}</ErrorText>
    </Screen>
  );
}
