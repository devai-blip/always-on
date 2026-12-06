import { useEffect, useState } from 'react';
import { Image, Pressable, ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { pickImages, uploadImage, type Picked } from '@/lib/images';
import { postsByIds, type FullPost } from '@/lib/social';
import { useT } from '@/lib/i18n';
import { radius, space } from '@/lib/theme';
import { Body, Button, ChoiceRow, ErrorText, Input, Screen, ToggleRow } from '@/components/ui';

type Vis = 'public' | 'followers' | 'unlisted' | 'private';

export default function Compose() {
  const t = useT();
  const params = useLocalSearchParams<{ quote?: string }>();
  const [body, setBody] = useState('');
  const [photos, setPhotos] = useState<Picked[]>([]);
  const [alts, setAlts] = useState<string[]>([]);
  const [vis, setVis] = useState<Vis>('public');
  const [schedule, setSchedule] = useState('');
  const [sensitive, setSensitive] = useState(false);
  const [comments, setComments] = useState(true);
  const [quote, setQuote] = useState<FullPost | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { if (params.quote) postsByIds([params.quote]).then(([p]) => setQuote(p ?? null)); }, [params.quote]);

  const post = async () => {
    setBusy(true); setError(null);
    try {
      const uploaded = [];
      for (const p of photos) uploaded.push(await uploadImage(p));
      const publishedAt = schedule.trim() ? new Date(schedule.trim().replace(' ', 'T')).toISOString() : undefined;
      const { data, error: e } = await supabase.from('posts').insert({
        kind: uploaded.length ? 'photo' : 'text', body: body.trim() || null, visibility: vis, is_sensitive: sensitive,
        comments_enabled: comments, quote_of_id: quote?.id ?? null, ...(publishedAt ? { published_at: publishedAt } : {}),
      }).select('id').single();
      if (e) throw e;
      if (uploaded.length) {
        const { error: me } = await supabase.from('post_media').insert(uploaded.map((u, i) => ({
          post_id: data.id, position: i, image_path: u.path, width: u.width, height: u.height, alt: alts[i]?.trim() || null })));
        if (me) throw me;
      }
      router.replace(`/post/${data.id}`);
    } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  };

  return (
    <Screen scroll>
      <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
        <Button small variant="secondary" title={`📷 ${t('compose.photos')}`} onPress={async () => setPhotos([...photos, ...(await pickImages(true))].slice(0, 20))} />
        <Button small variant="secondary" title={`🎬 ${t('compose.video')}`} onPress={() => router.replace('/upload')} />
        <Button small variant="secondary" title={`⭕ ${t('compose.story')}`} onPress={() => router.replace('/story/new')} />
        <Button small variant="secondary" title={`🔴 ${t('compose.live')}`} onPress={() => router.replace('/live')} />
      </View>
      <Input value={body} onChangeText={setBody} placeholder={t('compose.placeholder')} multiline maxLength={5000} style={{ minHeight: 120, textAlignVertical: 'top' }} />
      {quote ? <Body muted numberOfLines={3}>“{quote.body}” — @{quote.author?.username}</Body> : null}
      {photos.length ? (
        <ScrollView horizontal contentContainerStyle={{ gap: space.sm }}>
          {photos.map((p, i) => (
            <View key={p.uri} style={{ gap: space.xs, width: 140 }}>
              <Pressable onLongPress={() => setPhotos(photos.filter((_, j) => j !== i))}>
                <Image source={{ uri: p.uri }} style={{ width: 140, height: 140, borderRadius: radius.md }} />
              </Pressable>
              <Input placeholder={t('compose.alt', { n: i + 1 })} value={alts[i] ?? ''} onChangeText={(v) => { const a = [...alts]; a[i] = v; setAlts(a); }} maxLength={500} />
            </View>
          ))}
        </ScrollView>
      ) : null}
      <ChoiceRow label={t('compose.visibility')} value={vis} onChange={setVis} options={[
        { value: 'public', label: t('compose.public') }, { value: 'followers', label: t('compose.followers') },
        { value: 'unlisted', label: t('compose.unlisted') }, { value: 'private', label: t('compose.private') }]} />
      <Input label={t('compose.schedule')} value={schedule} onChangeText={setSchedule} placeholder="2026-12-24 19:00" />
      <ToggleRow label={t('compose.sensitive')} value={sensitive} onChange={setSensitive} />
      <ToggleRow label={t('compose.allowComments')} value={comments} onChange={setComments} />
      <Button title={t('compose.post')} onPress={post} loading={busy} disabled={!body.trim() && !photos.length} />
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
