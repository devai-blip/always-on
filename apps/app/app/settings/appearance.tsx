import { Stack } from 'expo-router';
import { useT } from '@/lib/i18n';
import { ChoiceRow, ErrorText, Screen } from '@/components/ui';
import { useSettingSaver } from '@/components/SettingsBits';

export default function Appearance() {
  const t = useT();
  const { settings, set, error } = useSettingSaver();
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: t('settings.appearance') }} />
      <ChoiceRow label={t('settings.theme')} value={settings.theme} onChange={(v) => set({ theme: v })}
        options={[{ value: 'dark', label: t('settings.dark') }, { value: 'light', label: t('settings.light') }, { value: 'system', label: t('settings.system') }]} />
      <ChoiceRow label={t('settings.language')} value={settings.language} onChange={(v) => set({ language: v })}
        options={[{ value: 'id', label: 'Bahasa Indonesia' }, { value: 'en', label: 'English' }]} />
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
