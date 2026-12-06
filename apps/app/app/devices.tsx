import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { approveLink, currentDeviceId, holdsMasterKey, listMyDevices, revokeDevice } from '@/lib/e2ee';
import { friendlyError } from '@/lib/supabase';
import { confirmAsync } from '@/lib/confirm';
import { useT } from '@/lib/i18n';
import { radius, space, useColors } from '@/lib/theme';
import { QrScanner } from '@/components/QrScanner';
import { Body, Button, ErrorText, Notice, Screen, Title } from '@/components/ui';

type Device = Awaited<ReturnType<typeof listMyDevices>>[number];

export default function Devices() {
  const t = useT();
  const c = useColors();
  const [devices, setDevices] = useState<Device[]>([]);
  const [scanning, setScanning] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const me = currentDeviceId();
  const load = useCallback(() => { listMyDevices().then(setDevices).catch((e) => setError(friendlyError(e))); }, []);
  useEffect(load, [load]);
  const onCode = async (code: string) => {
    setScanning(false); setBusy(true); setError(null); setNotice(null);
    try { const r = await approveLink(code); setNotice(`"${r.deviceName}" ✓ · ${r.synced} pesan lama disalin.`); load(); }
    catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  };
  const revoke = async (d: Device) => {
    if (!(await confirmAsync(`${t('device.revoke')} "${d.name}"?`, t('device.note'), t('device.revoke')))) return;
    try { await revokeDevice(d.id); load(); } catch (e) { setError(friendlyError(e)); }
  };
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: t('settings.devices') }} />
      <Body muted>{t('device.note')}</Body>
      {devices.map((d) => (
        <View key={d.id} style={{ flexDirection: 'row', alignItems: 'center', padding: space.md, backgroundColor: c.surface, borderRadius: radius.lg, opacity: d.revoked_at ? 0.5 : 1 }}>
          <View style={{ flex: 1 }}>
            <Text style={{ color: c.text, fontWeight: '600' }}>{d.name} {d.id === me ? t('device.thisDevice') : ''}</Text>
            <Text style={{ color: c.textMuted, fontSize: 13 }}>{d.platform} · {new Date(d.last_seen_at).toLocaleDateString()}{d.revoked_at ? ` · ${t('device.revoked').split('.')[0]}` : ''}</Text>
          </View>
          {d.id !== me && !d.revoked_at && holdsMasterKey() ? <Button small title={t('device.revoke')} variant="ghost" onPress={() => revoke(d)} /> : null}
        </View>
      ))}
      <Title>{t('device.link')}</Title>
      <Body muted>{t('device.instructions')}</Body>
      <Body muted>{t('device.history')}</Body>
      {scanning ? <QrScanner onCode={onCode} /> : <Button title={t('device.link')} onPress={() => setScanning(true)} loading={busy} disabled={!holdsMasterKey()} />}
      {notice ? <Notice>{notice}</Notice> : null}
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
