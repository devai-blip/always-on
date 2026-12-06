import { useEffect, useState } from 'react';
import { Image, Text } from 'react-native';
import { Stack, router } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { saveBytes } from '@/lib/blob';
import { utf8Encode } from '@always-on/e2ee';
import { confirmAsync } from '@/lib/confirm';
import { useT } from '@/lib/i18n';
import { space, useColors } from '@/lib/theme';
import { Body, Button, Card, ErrorText, Input, Notice, Screen } from '@/components/ui';

export default function Account() {
  const t = useT();
  const c = useColors();
  const [pw, setPw] = useState('');
  const [factor, setFactor] = useState<{ id: string; status: string } | null>(null);
  const [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null);
  const [code, setCode] = useState('');
  const [deletion, setDeletion] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = async () => {
    const { data } = await supabase.auth.mfa.listFactors();
    const f = data?.totp?.[0];
    setFactor(f ? { id: f.id, status: f.status } : null);
    const { data: d } = await supabase.from('account_deletions').select('purge_after').maybeSingle();
    setDeletion(d?.purge_after ?? null);
  };
  useEffect(() => { load(); }, []);
  const wrap = async (fn: () => Promise<void>) => { setError(null); setNotice(null); try { await fn(); } catch (e) { setError(friendlyError(e)); } };
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: t('settings.account') }} />
      <Card style={{ gap: space.sm }}>
        <Body bold>{t('settings.changePassword')}</Body>
        <Input value={pw} onChangeText={setPw} secureTextEntry placeholder={t('auth.newPassword')} autoComplete="new-password" />
        <Button small title={t('auth.setPassword')} disabled={pw.length < 8} onPress={() => wrap(async () => {
          const { error: e } = await supabase.auth.updateUser({ password: pw }); if (e) throw e; setPw(''); setNotice(t('common.done'));
        })} />
      </Card>
      <Card style={{ gap: space.sm }}>
        <Body bold>{t('settings.mfa')}</Body>
        {factor?.status === 'verified' ? (
          <>
            <Notice>{t('settings.mfaOn')}</Notice>
            <Button small variant="secondary" title={t('settings.mfaDisable')} onPress={() => wrap(async () => {
              const { error: e } = await supabase.auth.mfa.unenroll({ factorId: factor.id }); if (e) throw e; load();
            })} />
          </>
        ) : enroll ? (
          <>
            <Body muted>{t('settings.mfaScan')}</Body>
            <Image source={{ uri: enroll.qr }} style={{ width: 200, height: 200, alignSelf: 'center', backgroundColor: '#fff' }} />
            <Text selectable style={{ color: c.textMuted, textAlign: 'center' }}>{enroll.secret}</Text>
            <Input value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} placeholder={t('auth.mfaCode')} />
            <Button small title={t('common.continue')} disabled={code.length !== 6} onPress={() => wrap(async () => {
              const { error: e } = await supabase.auth.mfa.challengeAndVerify({ factorId: enroll.id, code }); if (e) throw e;
              setEnroll(null); setCode(''); load();
            })} />
          </>
        ) : (
          <Button small title={t('settings.mfa')} onPress={() => wrap(async () => {
            if (factor) await supabase.auth.mfa.unenroll({ factorId: factor.id });
            const { data, error: e } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Always On' });
            if (e) throw e;
            setEnroll({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret });
          })} />
        )}
      </Card>
      <Button variant="secondary" title={t('settings.signOutOthers')} onPress={() => wrap(async () => {
        const { error: e } = await supabase.auth.signOut({ scope: 'others' }); if (e) throw e; setNotice(t('common.done'));
      })} />
      <Button variant="secondary" title={t('settings.export')} onPress={() => wrap(async () => {
        const { data, error: e } = await supabase.rpc('export_my_data'); if (e) throw e;
        saveBytes(utf8Encode(JSON.stringify(data, null, 2)), 'application/json', 'always-on-data.json');
      })} />
      <Card style={{ gap: space.sm }}>
        <Body bold>{t('settings.deleteAccount')}</Body>
        <Body muted>{deletion ? t('settings.deleteScheduled', { t: new Date(deletion).toLocaleDateString() }) : t('settings.deleteNote')}</Body>
        {deletion ? (
          <Button small variant="secondary" title={t('settings.cancelDelete')} onPress={() => wrap(async () => {
            const { error: e } = await supabase.rpc('cancel_account_deletion'); if (e) throw e; load();
          })} />
        ) : (
          <Button small variant="danger" title={t('settings.deleteAccount')} onPress={() => wrap(async () => {
            if (!(await confirmAsync(t('settings.deleteAccount'), t('settings.deleteNote'), t('common.delete')))) return;
            const { error: e } = await supabase.rpc('request_account_deletion'); if (e) throw e;
            await supabase.auth.signOut(); router.replace('/(auth)/login');
          })} />
        )}
      </Card>
      {notice ? <Notice>{notice}</Notice> : null}
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
