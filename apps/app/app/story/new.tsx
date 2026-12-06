import { useState } from 'react';
import { Image, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { pickImages, uploadImage, type Picked } from '@/lib/images';
import { useT } from '@/lib/i18n';
import { radius, space } from '@/lib/theme';
import { Button, ErrorText, Input, Screen, ToggleRow } from '@/components/ui';

const COLORS = ['#FFB020', '#3D5AFE', '#00BFA5', '#FF4D6D', '#7C4DFF', '#0E0F12'];

export default function NewStory() {
  const t = useT();
  const [img, setImg] = useState<Picked | null>(null);
  const [text, setText] = useState('');
  const [bg, setBg] = useState(COLORS[0]);
  const [close, setClose] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Screen scroll>
      <Pressable onPress={async () => { const [a] = await pickImages(false); if (a) setImg(a); }} accessibilityRole="button"
        style={{ aspectRatio: 9 / 16, maxHeight: 520, alignSelf: 'center', width: '100%', maxWidth: 300, borderRadius: radius.lg, overflow: 'hidden',
          backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
        {img ? <Image source={{ uri: img.uri }} style={{ position: 'absolute', width: '100%', height: '100%' }} resizeMode="cover" /> : null}
        <Text style={{ color: '#fff', fontSize: 24, fontWeight: '800', textAlign: 'center', padding: space.lg, textShadowColor: '#000', textShadowRadius: 6 }}>
          {text || (img ? '' : '📷')}
        </Text>
      </Pressable>
      <View style={{ flexDirection: 'row', gap: space.sm, justifyContent: 'center' }}>
        {COLORS.map((col) => (
          <Pressable key={col} onPress={() => setBg(col)} accessibilityLabel={col}
            style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: col, borderWidth: bg === col ? 3 : 1, borderColor: '#fff' }} />
        ))}
      </View>
      <Input value={text} onChangeText={setText} placeholder={t('story.text')} maxLength={500} />
      <ToggleRow label={t('story.closeFriends')} value={close} onChange={setClose} />
      <Button title={t('story.share')} loading={busy} disabled={!img && !text.trim()} onPress={async () => {
        setBusy(true); setError(null);
        try {
          const path = img ? (await uploadImage(img)).path : null;
          const { error: e } = await supabase.from('stories').insert({ image_path: path, text: text.trim() || null, bg_color: bg, audience: close ? 'close_friends' : 'all' });
          if (e) throw e;
          router.back();
        } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
      }} />
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
