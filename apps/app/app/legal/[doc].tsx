import { Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { LEGAL } from '@/lib/legal';
import { space, useColors } from '@/lib/theme';
import { Body, Screen, Segmented, Title } from '@/components/ui';

type D = keyof typeof LEGAL;

export default function Legal() {
  const { doc } = useLocalSearchParams<{ doc: D }>();
  const c = useColors();
  const d = LEGAL[doc] ?? LEGAL.terms;
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: d.title }} />
      <Segmented value={(LEGAL[doc] ? doc : 'terms') as D} onChange={(v) => router.setParams({ doc: v })}
        options={[{ value: 'terms', label: 'Ketentuan' }, { value: 'privacy', label: 'Privasi' }, { value: 'guidelines', label: 'Pedoman' }, { value: 'children', label: 'Anak' }]} />
      <Title>{d.title}</Title>
      <Body muted>Berlaku sejak {d.updated}</Body>
      {d.sections.map(([h, p]) => (
        <View key={h} style={{ gap: space.xs }}>
          <Text style={{ color: c.text, fontWeight: '700', fontSize: 17 }} accessibilityRole="header">{h}</Text>
          <Body>{p}</Body>
        </View>
      ))}
    </Screen>
  );
}
