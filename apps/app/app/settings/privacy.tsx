import { useState } from 'react';
import { Stack } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import { useT } from '@/lib/i18n';
import { ChoiceRow, ErrorText, Screen, ToggleRow } from '@/components/ui';
import { usePolicyOptions, useSettingSaver } from '@/components/SettingsBits';

export default function Privacy() {
  const t = useT();
  const { profile, refreshProfile } = useSession();
  const { settings, set, error } = useSettingSaver();
  const opts = usePolicyOptions();
  const [err2, setErr2] = useState<string | null>(null);
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: t('settings.privacy') }} />
      <ToggleRow label={t('profile.privateAccount')} value={!!profile?.is_private} onChange={async (v) => {
        setErr2(null);
        const { error: e } = await supabase.from('profiles').update({ is_private: v }).eq('id', profile!.id);
        if (e) setErr2(friendlyError(e)); else refreshProfile();
      }} />
      <ChoiceRow label={t('settings.dm')} value={settings.dm_policy} options={opts} onChange={(v) => set({ dm_policy: v })} />
      <ChoiceRow label={t('settings.callWho')} value={settings.call_policy} options={opts} onChange={(v) => set({ call_policy: v })} />
      <ChoiceRow label={t('settings.comment')} value={settings.comment_policy} options={opts} onChange={(v) => set({ comment_policy: v })} />
      <ChoiceRow label={t('settings.mention')} value={settings.mention_policy} options={opts} onChange={(v) => set({ mention_policy: v })} />
      <ToggleRow label={t('settings.lastSeen')} value={settings.show_last_seen} onChange={(v) => set({ show_last_seen: v })} />
      <ToggleRow label={t('settings.readReceipts')} value={settings.read_receipts} onChange={(v) => set({ read_receipts: v })} />
      <ErrorText>{error ?? err2}</ErrorText>
    </Screen>
  );
}
