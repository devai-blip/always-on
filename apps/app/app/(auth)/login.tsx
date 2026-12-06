import { useEffect, useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { supabase, friendlyError, callFunction, serverReachable } from '@/lib/supabase';
import { SITE_URL, webAppUrl } from '@/lib/config';
import { useT, type TKey } from '@/lib/i18n';
import { family, glowShadow, radius, shadow, space, useColors } from '@/lib/theme';
import { Brand, Button, ErrorText, Glow, Gradient, Input, LogoMark, Notice, Screen } from '@/components/ui';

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
  const [offline, setOffline] = useState(false);
  useEffect(() => { serverReachable().then((ok) => setOffline(!ok)); }, []);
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
    await callFunction('signup', { email: em, password });
    const { error: e } = await supabase.auth.signInWithPassword({ email: em, password });
    if (e) throw e;
    router.replace('/');
  });
  const forgot = () => run(async () => {
    await supabase.auth.resetPasswordForEmail(em, { redirectTo: Platform.OS === 'web' ? webAppUrl('/reset') : `${SITE_URL}/reset` });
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
    // Google sends people back to a real web address; a local file or a preview cannot receive them
    const here = Platform.OS === 'web' && /^https?:$/.test(window.location.protocol) && !offline;
    if (Platform.OS === 'web' && !here) { await Linking.openURL(SITE_URL + '/'); throw new Error(t('err.network')); }
    const { error: e } = await supabase.auth.signInWithOAuth({ provider: 'google',
      options: { redirectTo: Platform.OS === 'web' ? webAppUrl('/') : 'alwayson://', queryParams: { prompt: 'select_account' } } });
    if (e) throw e;
  });

  const wide = width >= 960;
  const chips: [keyof typeof Ionicons.glyphMap, TKey][] = [['images', 'auth.chipFeed'], ['play-circle', 'auth.chipVideo'], ['radio', 'auth.chipLive'],
    ['lock-closed', 'auth.chipChat'], ['call', 'auth.chipCall']];
  const signup = mode === 'signup';
  return (
    <Screen padded={false} edges={['top', 'left', 'right', 'bottom']}>
      <Orbs />
      <ScrollView contentContainerStyle={{ flexGrow: 1, flexDirection: wide ? 'row' : 'column', alignItems: 'center', justifyContent: 'center',
        padding: wide ? space.xxl : space.lg, gap: wide ? 72 : space.xl }}>
        <View style={{ maxWidth: 520, gap: space.lg, alignItems: wide ? 'flex-start' : 'center' }}>
          {wide ? <Brand size={34} /> : <LogoMark size={76} />}
          <Text style={{ color: c.text, fontSize: wide ? 52 : 32, lineHeight: wide ? 56 : 38, fontWeight: '800', letterSpacing: -1.4,
            textAlign: wide ? 'left' : 'center', fontFamily: family }}>
            {t('auth.heroTitle')}
          </Text>
          <Text style={{ color: c.textMuted, fontSize: wide ? 18 : 16, lineHeight: wide ? 28 : 24, textAlign: wide ? 'left' : 'center', fontFamily: family }}>
            {t('auth.heroBody')}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, justifyContent: wide ? 'flex-start' : 'center' }}>
            {chips.map(([icon, key]) => (
              <View key={key} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill,
                backgroundColor: c.glass, borderWidth: 1, borderColor: c.border }}>
                <Ionicons name={icon} size={15} color={c.accentText} />
                <Text style={{ color: c.text, fontWeight: '600', fontSize: 13, fontFamily: family }}>{t(key)}</Text>
              </View>
            ))}
          </View>
          {wide ? <Preview /> : null}
        </View>

        <View style={{ width: '100%', maxWidth: 440, backgroundColor: c.glass, borderRadius: radius.xl, borderWidth: 1, borderColor: c.border,
          padding: wide ? space.xxl : space.xl, gap: space.md, ...shadow(3) }}>
          {offline ? (
            <View style={{ gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: 'rgba(255,176,32,0.12)', borderWidth: 1, borderColor: 'rgba(255,176,32,0.4)' }}>
              <Text style={{ color: c.text, fontWeight: '700', fontFamily: family }}>{t('auth.offline')}</Text>
              <Text style={{ color: c.textMuted, fontFamily: family }}>{t('err.network')}</Text>
              <Button small title={t('auth.openWeb')} onPress={() => Linking.openURL(SITE_URL + '/')} icon={<Ionicons name="open-outline" size={16} color={c.onAccent} />} />
            </View>
          ) : null}
          {mode === 'mfa' ? (
            <>
              <Text style={{ color: c.text, fontSize: 24, fontWeight: '800', fontFamily: family }}>{t('auth.mfaCode')}</Text>
              <Input value={code} onChangeText={setCode} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" accessibilityLabel={t('auth.mfaCode')} />
              <Button title={t('auth.signIn')} onPress={verifyMfa} loading={busy} disabled={code.trim().length !== 6} />
            </>
          ) : (
            <>
              {mode !== 'code' ? (
                <View style={{ flexDirection: 'row', backgroundColor: c.surfaceRaised, borderRadius: radius.pill, padding: 4 }} accessibilityRole="tablist">
                  {(['signin', 'signup'] as const).map((m) => (
                    <Pressable key={m} onPress={() => { setMode(m); setError(null); }} accessibilityRole="tab" accessibilityState={{ selected: mode === m }}
                      style={{ flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: radius.pill, overflow: 'hidden' }}>
                      {mode === m ? <Gradient style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} /> : null}
                      <Text style={{ fontWeight: '700', color: mode === m ? c.onAccent : c.textMuted, fontFamily: family }}>
                        {m === 'signin' ? t('auth.signIn') : t('auth.signUp')}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
              <Text style={{ color: c.text, fontSize: 24, fontWeight: '800', letterSpacing: -0.5, marginTop: space.xs, fontFamily: family }}>
                {signup ? t('auth.join') : mode === 'code' ? t('auth.code') : t('auth.welcome')}
              </Text>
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
                  <Input label={t('auth.password')} value={password} onChangeText={setPassword} secureTextEntry autoComplete={signup ? 'new-password' : 'current-password'}
                    placeholder={t('auth.passwordHint')} onSubmitEditing={signup ? signUp : signIn} />
                  {mode === 'signin' ? (
                    <Pressable onPress={forgot} disabled={!validEmail} style={{ alignSelf: 'flex-end' }} accessibilityRole="button">
                      <Text style={{ color: validEmail ? c.accentText : c.textMuted, fontWeight: '600', fontFamily: family }}>{t('auth.forgot')}</Text>
                    </Pressable>
                  ) : null}
                  <Button title={signup ? t('auth.signUp') : t('auth.signIn')} onPress={signup ? signUp : signIn} loading={busy}
                    disabled={!validEmail || password.length < 8} />
                </>
              )}
              <ErrorText>{error}</ErrorText>
              <Notice>{notice}</Notice>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, marginVertical: 2 }}>
                <View style={{ flex: 1, height: 1, backgroundColor: c.border }} />
                <Text style={{ color: c.textMuted, fontFamily: family }}>{t('auth.or')}</Text>
                <View style={{ flex: 1, height: 1, backgroundColor: c.border }} />
              </View>
              <Pressable onPress={google} disabled={busy} accessibilityRole="button" accessibilityLabel={t('auth.google')}
                style={({ pressed }) => ({ minHeight: 50, borderRadius: radius.pill, backgroundColor: '#FFFFFF', flexDirection: 'row', alignItems: 'center',
                  justifyContent: 'center', gap: 10, borderWidth: 1, borderColor: '#DADCE0', opacity: pressed ? 0.85 : 1 })}>
                <GoogleG />
                <Text style={{ color: '#1F1F1F', fontWeight: '700', fontSize: 16, fontFamily: family }}>{t('auth.google')}</Text>
              </Pressable>
              <Button title={mode === 'code' ? t('auth.signIn') : t('auth.code')} variant="ghost" small onPress={() => { setMode(mode === 'code' ? 'signin' : 'code'); setCodeSent(false); setError(null); }} />
            </>
          )}
          <Text style={{ color: c.textMuted, fontSize: 12, textAlign: 'center', fontFamily: family }} onPress={() => router.push('/legal/terms')}>
            {t('legal.terms')} · {t('legal.privacy')}
          </Text>
        </View>
      </ScrollView>
    </Screen>
  );
}

/** Two soft light sources behind the sign-in screen. */
function Orbs() {
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, overflow: 'hidden' }}>
      <Gradient colors={['rgba(255,176,32,0.30)', 'rgba(255,176,32,0)']} style={{ position: 'absolute', width: 620, height: 620, borderRadius: 310, top: -260, left: -180 }} />
      <Gradient colors={['rgba(255,90,95,0)', 'rgba(255,90,95,0.22)']} style={{ position: 'absolute', width: 560, height: 560, borderRadius: 280, bottom: -240, right: -160 }} />
      <Glow height={420} />
    </View>
  );
}

/** A small, live-looking preview of the app: a story row, a post and a chat bubble. */
function Preview() {
  const c = useColors();
  const people = ['Rani', 'Dimas', 'Sari', 'Bayu', 'Nia'];
  return (
    <View style={{ width: '100%', marginTop: space.md, gap: space.md }}>
      <View style={{ flexDirection: 'row', gap: space.md }}>
        {people.map((n, i) => (
          <View key={n} style={{ alignItems: 'center', gap: 6 }}>
            <Gradient style={{ width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' }}>
              <View style={{ width: 52, height: 52, borderRadius: 26, borderWidth: 2, borderColor: c.bg, backgroundColor: `hsl(${i * 67}, 35%, 30%)`,
                alignItems: 'center', justifyContent: 'center' }}>
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 20, fontFamily: family }}>{n[0]}</Text>
              </View>
            </Gradient>
            <Text style={{ color: c.textMuted, fontSize: 12, fontFamily: family }}>{n}</Text>
          </View>
        ))}
      </View>
      <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'flex-end' }}>
        <View style={{ flex: 1, backgroundColor: c.glass, borderRadius: radius.lg, borderWidth: 1, borderColor: c.border, padding: space.md, gap: space.sm, ...shadow(2) }}>
          <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
            <View style={{ width: 30, height: 30, borderRadius: 15, backgroundColor: 'hsl(67, 35%, 30%)', alignItems: 'center', justifyContent: 'center' }}>
              <Text style={{ color: '#fff', fontWeight: '800', fontFamily: family }}>D</Text>
            </View>
            <Text style={{ color: c.text, fontWeight: '700', fontFamily: family }}>Dimas</Text>
            <Text style={{ color: c.textMuted, fontSize: 12, fontFamily: family }}>· 2 mnt</Text>
          </View>
          <Gradient colors={['#2B1B4A', '#FF8A2B', '#FFC23D']} style={{ height: 96, borderRadius: radius.md, justifyContent: 'flex-end', padding: space.sm }}>
            <Text style={{ color: '#fff', fontWeight: '800', fontFamily: family }}>Senja di Anyer 🌅</Text>
          </Gradient>
          <View style={{ flexDirection: 'row', gap: space.lg }}>
            <Ionicons name="heart" size={18} color={c.live} /><Ionicons name="chatbubble-outline" size={18} color={c.textMuted} /><Ionicons name="repeat" size={18} color={c.textMuted} />
          </View>
        </View>
        <View style={{ width: 200, gap: space.sm }}>
          <View style={{ alignSelf: 'flex-start', backgroundColor: c.surfaceRaised, borderRadius: 18, borderBottomLeftRadius: 6, paddingHorizontal: 14, paddingVertical: 10 }}>
            <Text style={{ color: c.text, fontFamily: family }}>Jadi ke Anyer Sabtu?</Text>
          </View>
          <Gradient style={{ alignSelf: 'flex-end', borderRadius: 18, borderBottomRightRadius: 6, paddingHorizontal: 14, paddingVertical: 10, ...glowShadow }}>
            <Text style={{ color: '#1A1203', fontWeight: '600', fontFamily: family }}>Jadi! Jam 6 pagi 🔒</Text>
          </Gradient>
        </View>
      </View>
    </View>
  );
}

function GoogleG() {
  return (
    <View style={{ width: 20, height: 20 }}>
      <Ionicons name="logo-google" size={20} color="#4285F4" />
    </View>
  );
}
