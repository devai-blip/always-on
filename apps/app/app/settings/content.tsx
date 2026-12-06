import { useState } from 'react';
import { Stack } from 'expo-router';
import { useT } from '@/lib/i18n';
import { Body, Button, ErrorText, Input, Screen, ToggleRow } from '@/components/ui';
import { useSettingSaver } from '@/components/SettingsBits';

export default function ContentSettings() {
  const t = useT();
  const { settings, set, error } = useSettingSaver();
  const [words, setWords] = useState(settings.hidden_words.join(', '));
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: t('settings.content') }} />
      <ToggleRow label={t('settings.hideSensitive')} value={settings.hide_sensitive} onChange={(v) => set({ hide_sensitive: v })} />
      <Body bold>{t('settings.hiddenWords')}</Body>
      <Input value={words} onChangeText={setWords} placeholder="kata1, kata2" multiline />
      <Button small title={t('common.save')} onPress={() => set({ hidden_words: words.split(',').map((w) => w.trim().toLowerCase()).filter(Boolean).slice(0, 200) })} />
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
