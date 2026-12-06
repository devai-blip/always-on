// Daily screen-time limit (own setting, or set by a parent through family pairing).
import { useEffect, useState } from 'react';
import { AppState, Modal, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSettings } from '@/lib/settings';
import { useT } from '@/lib/i18n';
import { space, useColors } from '@/lib/theme';
import { Body, Button, Title } from './ui';

export function WellbeingGuard() {
  const { settings } = useSettings();
  const t = useT();
  const c = useColors();
  const [over, setOver] = useState(false);
  const [snoozedUntil, setSnoozed] = useState(0);
  useEffect(() => {
    const limit = settings.daily_limit_minutes;
    if (!limit) { setOver(false); return; }
    const key = () => `ao.screentime.${new Date().toISOString().slice(0, 10)}`;
    const tick = async () => {
      if (AppState.currentState !== 'active') return;
      const used = Number((await AsyncStorage.getItem(key())) ?? 0) + 1;
      await AsyncStorage.setItem(key(), String(used));
      setOver(used >= limit && Date.now() > snoozedUntil);
    };
    const id = setInterval(tick, 60_000);
    tick();
    return () => clearInterval(id);
  }, [settings.daily_limit_minutes, snoozedUntil]);
  if (!over) return null;
  return (
    <Modal visible transparent animationType="fade">
      <View style={{ flex: 1, backgroundColor: c.overlay, justifyContent: 'center', padding: space.xl }}>
        <View style={{ backgroundColor: c.surface, borderRadius: 18, padding: space.xl, gap: space.md, maxWidth: 420, alignSelf: 'center' }}>
          <Title style={{ fontSize: 22 }}>⏰</Title>
          <Body>{t('settings.limitReached')}</Body>
          <Button title={t('common.close')} variant="secondary" onPress={() => { setSnoozed(Date.now() + 10 * 60_000); setOver(false); }} />
        </View>
      </View>
    </Modal>
  );
}
