import { useEffect, useState } from 'react';
import { Text } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import { safetyNumberWith, trustCurrentIdentity } from '@/lib/e2ee';
import { friendlyError } from '@/lib/supabase';
import { useT } from '@/lib/i18n';
import { radius, space, useColors } from '@/lib/theme';
import { Body, Button, ErrorText, Screen } from '@/components/ui';

export default function Safety() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const t = useT();
  const c = useColors();
  const [code, setCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  useEffect(() => { if (userId) safetyNumberWith(userId).then(setCode).catch((e) => setError(friendlyError(e))); }, [userId]);
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: t('chat.safety') }} />
      <Body muted>{t('safety.note')}</Body>
      {code ? <Text selectable style={{ color: c.text, fontSize: 22, letterSpacing: 2, lineHeight: 36, textAlign: 'center', fontVariant: ['tabular-nums'],
        backgroundColor: c.surface, padding: space.lg, borderRadius: radius.lg }}>{code}</Text> : null}
      <Button title={done ? t('safety.trusted') : t('safety.trust')} disabled={!code || done}
        onPress={async () => { await trustCurrentIdentity(userId!); setDone(true); }} />
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
