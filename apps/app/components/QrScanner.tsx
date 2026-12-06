// Android / iOS: scan the link code with the camera.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { Body, Button, Input } from './ui';
import { radius, space } from '@/lib/theme';

export function QrScanner({ onCode }: { onCode: (text: string) => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const [manual, setManual] = useState('');
  const [done, setDone] = useState(false);
  return (
    <View style={{ gap: space.md }}>
      {permission?.granted ? (
        <View style={styles.cam}>
          <CameraView
            style={StyleSheet.absoluteFill}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={done ? undefined : ({ data }) => {
              if (data.startsWith('aolink:')) { setDone(true); onCode(data); }
            }}
          />
        </View>
      ) : (
        <Button title="Izinkan kamera untuk memindai" onPress={requestPermission} variant="secondary" />
      )}
      <Body muted>Atau tempel kode teks dari perangkat baru:</Body>
      <Input value={manual} onChangeText={setManual} placeholder="aolink:…" autoCapitalize="none" autoCorrect={false} />
      <Button title="Pakai kode" variant="secondary" disabled={!manual.startsWith('aolink:')} onPress={() => onCode(manual)} />
    </View>
  );
}

const styles = StyleSheet.create({ cam: { height: 280, borderRadius: radius.lg, overflow: 'hidden' } });
