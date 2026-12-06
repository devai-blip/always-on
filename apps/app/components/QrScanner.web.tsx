// Web: no camera scanning here; paste the text code shown under the QR on the new device.
import { useState } from 'react';
import { View } from 'react-native';
import { Body, Button, Input } from './ui';
import { space } from '@/lib/theme';

export function QrScanner({ onCode }: { onCode: (text: string) => void }) {
  const [manual, setManual] = useState('');
  return (
    <View style={{ gap: space.md }}>
      <Body muted>Tempel kode teks yang tampil di bawah QR pada perangkat baru:</Body>
      <Input value={manual} onChangeText={setManual} placeholder="aolink:…" autoCapitalize="none" autoCorrect={false} />
      <Button title="Pakai kode" disabled={!manual.trim().startsWith('aolink:')} onPress={() => onCode(manual.trim())} />
    </View>
  );
}
