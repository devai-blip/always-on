import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { router } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import { useT } from '@/lib/i18n';
import { pickImages, uploadImage } from '@/lib/images';
import { space } from '@/lib/theme';
import { Avatar, Body, Button, ErrorText, Input, Screen } from '@/components/ui';

export default function Onboarding() {
  const t = useT();
  const { refreshProfile, session } = useSession();
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [birth, setBirth] = useState('');
  const [avatar, setAvatar] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const validUser = /^[a-z0-9_.]{3,30}$/.test(username);
  const validBirth = /^\d{4}-\d{2}-\d{2}$/.test(birth) && !Number.isNaN(Date.parse(birth));

  const save = async () => {
    setBusy(true); setError(null);
    const { error: e } = await supabase.rpc('complete_onboarding', { p_username: username, p_display_name: name.trim() || username, p_birth_date: birth });
    if (!e && avatar) await supabase.from('profiles').update({ avatar_path: avatar }).eq('id', session!.user.id);
    setBusy(false);
    if (e) { setError(friendlyError(e)); return; }
    await refreshProfile();
    router.replace('/');
  };

  return (
    <Screen scroll>
      <Body muted>{t('onb.intro')}</Body>
      <Pressable onPress={async () => {
        const [a] = await pickImages(false, true);
        if (a) { try { setAvatar((await uploadImage(a)).path); } catch (e) { setError(friendlyError(e)); } }
      }} accessibilityRole="button" accessibilityLabel={t('onb.photo')} style={{ alignSelf: 'center', alignItems: 'center', gap: space.sm }}>
        <Avatar path={avatar} name={name || username || '?'} size={96} ring />
        <Body muted>{t('onb.photo')}</Body>
      </Pressable>
      <Input label={t('onb.username')} value={username} onChangeText={(v) => setUsername(v.toLowerCase().trim())} autoCapitalize="none"
        error={username && !validUser ? t('onb.usernameRule') : null} />
      <Input label={t('onb.name')} value={name} onChangeText={setName} maxLength={60} />
      <Input label={t('onb.birth')} value={birth} onChangeText={setBirth} placeholder="2004-08-17" keyboardType="numbers-and-punctuation" maxLength={10} />
      <Body muted>{t('onb.birthNote')}</Body>
      <View><Button title={t('common.save')} onPress={save} loading={busy} disabled={!validUser || !validBirth} /></View>
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
