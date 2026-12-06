import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import QRCode from 'react-native-qrcode-svg';
import { createIdentity, resetIdentity, startLink } from '@/lib/e2ee';
import { useSession } from '@/lib/session';
import { friendlyError } from '@/lib/supabase';
import { confirmAsync } from '@/lib/confirm';
import { useT } from '@/lib/i18n';
import { radius, space, useColors } from '@/lib/theme';
import { Body, Button, Center, ErrorText, Screen, Title } from '@/components/ui';

export default function SetupDevice() {
  const t = useT();
  const c = useColors();
  const { e2ee, refreshE2EE } = useSession();
  const [qr, setQr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const finish = async () => { await refreshE2EE(); router.replace('/'); };

  useEffect(() => {
    if (e2ee !== 'needs-identity') return;
    setBusy(true);
    createIdentity().then(finish).catch((e) => setError(friendlyError(e))).finally(() => setBusy(false));
  }, [e2ee]);

  useEffect(() => {
    if (e2ee !== 'needs-link' && e2ee !== 'revoked') return;
    let cancel = () => {};
    startLink().then((l) => {
      setQr(l.qrText); cancel = l.cancel;
      l.wait.then(finish).catch((e) => setError(friendlyError(e)));
    }).catch((e) => setError(friendlyError(e)));
    return () => cancel();
  }, [e2ee]);

  useEffect(() => { if (e2ee === 'ready') router.replace('/'); }, [e2ee]);
  if (e2ee === 'needs-identity' || e2ee === 'loading' || e2ee === 'ready') {
    return <Screen><Center><ActivityIndicator color={c.accent} /><Body muted>{t('device.creating')}</Body><ErrorText>{error}</ErrorText></Center></Screen>;
  }
  return (
    <Screen scroll>
      <Title>{t('device.title')}</Title>
      {e2ee === 'revoked' ? <Body style={{ color: c.danger }}>{t('device.revoked')}</Body> : null}
      <Body muted>{t('device.instructions')}</Body>
      <View style={{ alignSelf: 'center', padding: space.lg, backgroundColor: '#fff', borderRadius: radius.lg }}>
        {qr ? <QRCode value={qr} size={220} /> : <ActivityIndicator />}
      </View>
      {qr ? <Button variant="secondary" title={t('device.copyCode')} onPress={() => Clipboard.setStringAsync(qr)} /> : null}
      <Body muted>{t('device.history')}</Body>
      <ErrorText>{error}</ErrorText>
      <View style={{ height: 1, backgroundColor: c.border }} />
      <Body muted>{t('device.lost')}</Body>
      <Button variant="danger" title={t('device.reset')} loading={busy} onPress={async () => {
        if (!(await confirmAsync(t('device.reset'), t('device.lost')))) return;
        setBusy(true);
        try { await resetIdentity(); await finish(); } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
      }} />
    </Screen>
  );
}
