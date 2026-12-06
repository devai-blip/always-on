import { useEffect, useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import { Stack, router } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import { pickImages, uploadImage } from '@/lib/images';
import { imageUrl } from '@/lib/config';
import { useT } from '@/lib/i18n';
import { radius, space, useColors } from '@/lib/theme';
import { Avatar, Body, Button, ErrorText, Input, Screen, ToggleRow } from '@/components/ui';

export default function EditProfile() {
  const t = useT();
  const c = useColors();
  const { profile, refreshProfile } = useSession();
  const p = profile as unknown as { id: string; username: string; display_name: string | null; bio: string | null; avatar_path: string | null;
    banner_path?: string | null; links?: string[] | null; is_private: boolean } | null;
  const [username, setUsername] = useState(p?.username ?? '');
  const [name, setName] = useState(p?.display_name ?? '');
  const [bio, setBio] = useState(p?.bio ?? '');
  const [links, setLinks] = useState((p?.links ?? []).join('\n'));
  const [priv, setPriv] = useState(!!p?.is_private);
  const [avatar, setAvatar] = useState(p?.avatar_path ?? null);
  const [banner, setBanner] = useState(p?.banner_path ?? null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (!p) refreshProfile(); }, []);
  if (!p) return null;
  const pick = async (which: 'avatar' | 'banner') => {
    const [a] = await pickImages(false, which === 'avatar');
    if (!a) return;
    try { const u = await uploadImage(a); if (which === 'avatar') setAvatar(u.path); else setBanner(u.path); } catch (e) { setError(friendlyError(e)); }
  };
  const save = async () => {
    setBusy(true); setError(null);
    const clean = links.split('\n').map((l) => l.trim()).filter((l) => /^https?:\/\/\S+$/i.test(l)).slice(0, 5);
    const { error: e } = await supabase.from('profiles').update({
      username: username.trim().toLowerCase(), display_name: name.trim() || null, bio: bio.trim() || null,
      links: clean, is_private: priv, avatar_path: avatar, banner_path: banner,
    }).eq('id', p.id);
    setBusy(false);
    if (e) setError(friendlyError(e)); else { await refreshProfile(); router.back(); }
  };
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: t('profile.edit') }} />
      <Pressable onPress={() => pick('banner')} accessibilityLabel="Banner"
        style={{ height: 120, borderRadius: radius.lg, backgroundColor: c.surfaceRaised, overflow: 'hidden' }}>
        {banner ? <Image source={{ uri: imageUrl(banner) }} style={{ width: '100%', height: '100%' }} /> : null}
      </Pressable>
      <View style={{ alignItems: 'center', marginTop: -48 }}>
        <Pressable onPress={() => pick('avatar')} accessibilityLabel={t('onb.photo')}><Avatar path={avatar} name={name || username} size={96} ring /></Pressable>
      </View>
      <Input label={t('onb.username')} value={username} onChangeText={setUsername} autoCapitalize="none" maxLength={30} />
      <Body muted>{t('onb.usernameRule')}</Body>
      <Input label={t('onb.name')} value={name} onChangeText={setName} maxLength={50} />
      <Input label={t('profile.bio')} value={bio} onChangeText={setBio} maxLength={300} multiline />
      <Input label={t('profile.links')} value={links} onChangeText={setLinks} multiline autoCapitalize="none" placeholder="https://…" />
      <ToggleRow label={t('profile.privateAccount')} value={priv} onChange={setPriv} />
      <ErrorText>{error}</ErrorText>
      <Button title={t('common.save')} loading={busy} onPress={save} />
    </Screen>
  );
}
