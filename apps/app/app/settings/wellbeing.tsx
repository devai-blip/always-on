import { Stack } from 'expo-router';
import { useT } from '@/lib/i18n';
import { Body, ChoiceRow, ErrorText, Screen } from '@/components/ui';
import { useSettingSaver } from '@/components/SettingsBits';

export default function Wellbeing() {
  const t = useT();
  const { settings, set, error } = useSettingSaver();
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: t('settings.wellbeing') }} />
      <Body muted>{t('settings.limitReached')}</Body>
      <ChoiceRow label={t('settings.dailyLimit')} value={String(settings.daily_limit_minutes ?? 0)}
        onChange={(v) => set({ daily_limit_minutes: v === '0' ? null : Number(v) })}
        options={[{ value: '0', label: t('common.off') }, { value: '30', label: '30 m' }, { value: '60', label: '1 j' }, { value: '120', label: '2 j' }, { value: '180', label: '3 j' }]} />
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
