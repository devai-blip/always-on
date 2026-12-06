import { useState } from 'react';
import { Image, Platform, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import { supabase, friendlyError, callFunction } from '@/lib/supabase';
import { useT } from '@/lib/i18n';
import { space, useColors } from '@/lib/theme';
import { Body, Button, ErrorText, Input, Notice, Screen, Title } from '@/components/ui';

type Mode = 'signin' | 'signup' | 'code' | 'mfa';

export default function Login() {
  const t = useT();
  const c = useColors();
  const { width } = useWindowDimensions();
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const em = email.trim().toLowerCase();
  const validEmail = /^\S+@\S+\.\S+$/.test(em);

  const afterSignIn = async () => {
    // a second factor (TOTP) is required when the account enrolled one
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (data?.nextLevel === 'aal2' && data.currentLevel !== 'aal2') { setMode('mfa'); return; }
    router.replace('/');
  };
  const run = async (fn: () => Promise<void>) => {
    setBusy(true); setError(null); setNotice(null);
    try { await fn(); } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  };
  const signIn = () => run(async () => {
    const { error: e } = await supabase.auth.signInWithPassword({ email: em, password });
    if (e) throw new Error(t('auth.badLogin'));
    await afterSignIn();
  });
  const signUp = () => run(async () => {
    try { await callFunction('signup', { email: em, password }); }
    catch (e) {
      const m = (e as Error).message;
      throw new Error(m === 'EMAIL_TAKEN' ? t('auth.emailTaken') : m === 'PASSWORD_WEAK' ? t('auth.passwordHint') : m === 'RATE_LIMITED' ? t('err.rate') : m);
    }
    const { error: e } = await supabase.auth.signInWithPassword({ email: em, password });
    if (e) throw e;
    router.replace('/');
  });
  const forgot = () => run(async () => {
    await supabase.auth.resetPasswordForEmail(em, { redirectTo: Platform.OS === 'web' ? `${window.location.origin}/reset` : undefined });
    setNotice(t('auth.resetSent'));
  });
  const sendCode = () => run(async () => {
    const { error: e } = await supabase.auth.signInWithOtp({ email: em, options: { shouldCreateUser: false } });
    if (e) throw e;
    setCodeSent(true);
  });
  const verifyCode = () => run(async () => {
    const { error: e } = await supabase.auth.verifyOtp({ email: em, token: code.trim(), type: 'email' });
    if (e) throw e;
    await afterSignIn();
  });
  const verifyMfa = () => run(async () => {
    const { data: f } = await supabase.auth.mfa.listFactors();
    const totp = f?.totp?.[0];
    if (!totp) throw new Error('no factor');
    const { error: e } = await supabase.auth.mfa.challengeAndVerify({ factorId: totp.id, code: code.trim() });
    if (e) throw e;
    router.replace('/');
  });
  const google = () => run(async () => {
    const { error: e } = await supabase.auth.signInWithOAuth({ provider: 'google',
      options: { redirectTo: Platform.OS === 'web' ? window.location.origin : 'alwayson://' } });
    if (e) throw e;
  });

  const wide = width >= 900;
  return (
    <Screen padded={false} edges={['top', 'left', 'right', 'bottom']}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, flexDirection: wide ? 'row' : 'column', alignItems: 'center', justifyContent: 'center', padding: space.xl, gap: space.xxl }}>
        <View style={{ maxWidth: 420, gap: space.md, alignItems: wide ? 'flex-start' : 'center' }}>
          <Image source={require('@/assets/icon.png')} style={{ width: wide ? 120 : 72, height: wide ? 120 : 72, borderRadius: 24 }} accessibilityLabel="Always On" />
          <Title style={{ fontSize: wide ? 44 : 32 }}>Always On</Title>
          <Body muted style={{ textAlign: wide ? 'left' : 'center' }}>{t('app.tagline')}</Body>
          {wide ? <Text style={{ color: c.textMuted }}>📸 Post & story · 🎬 Video pendek & panjang · 🔴 Live · 💬 Chat & panggilan terenkripsi</Text> : null}
        </View>
        <View style={{ gap: space.md, maxWidth: 420, width: '100%' }}>
          {mode === 'mfa' ? (
            <>
              <Input label={t('auth.mfaCode')} value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" />
              <Button title={t('auth.signIn')} onPress={verifyMfa} loading={busy} disabled={code.trim().length !== 6} />
            </>
          ) : (
            <>
              <Input label={t('auth.email')} value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none" autoComplete="email" placeholder="nama@email.com" />
              {mode === 'code' ? (
                codeSent ? (
                  <>
                    <Input label="Kode" value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={8} autoComplete="one-time-code" />
                    <Button title={t('auth.signIn')} onPress={verifyCode} loading={busy} disabled={code.trim().length < 6} />
                  </>
                ) : <Button title={t('common.send')} onPress={sendCode} loading={busy} disabled={!validEmail} />
              ) : (
                <>
                  <Input label={t('auth.password')} value={password} onChangeText={setPassword} secureTextEntry autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    placeholder={t('auth.passwordHint')} onSubmitEditing={mode === 'signup' ? signUp : signIn} />
                  <Button title={mode === 'signup' ? t('auth.signUp') : t('auth.signIn')} onPress={mode === 'signup' ? signUp : signIn} loading={busy}
                    disabled={!validEmail || password.length < 8} />
                </>
              )}
              <Button title={mode === 'signup' ? t('auth.haveAccount') : t('auth.noAccount')} variant="ghost" onPress={() => { setMode(mode === 'signup' ? 'signin' : 'signup'); setError(null); }} />
              {mode === 'signin' ? <Button title={t('auth.forgot')} variant="ghost" small onPress={forgot} disabled={!validEmail} /> : null}
              <Button title={mode === 'code' ? t('auth.signIn') : t('auth.code')} variant="ghost" small onPress={() => { setMode(mode === 'code' ? 'signin' : 'code'); setCodeSent(false); }} />
              <Button title={t('auth.google')} variant="secondary" onPress={google} />
            </>
          )}
          <ErrorText>{error}</ErrorText>
          <Notice>{notice}</Notice>
          <Text style={{ color: c.textMuted, fontSize: 12, textAlign: 'center' }} onPress={() => router.push('/legal/terms')}>
            {t('legal.terms')} · {t('legal.privacy')}
          </Text>
        </View>
      </ScrollView>
    </Screen>
  );
}
