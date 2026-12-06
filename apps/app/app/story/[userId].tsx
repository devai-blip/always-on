import { useEffect, useRef, useState } from 'react';
import { Image, Pressable, Text, TextInput, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { supabase } from '@/lib/supabase';
import { imageUrl } from '@/lib/config';
import { useSession } from '@/lib/session';
import { sendPayload } from '@/lib/e2ee';
import { useT, timeAgo } from '@/lib/i18n';
import { useSettings } from '@/lib/settings';
import { space } from '@/lib/theme';
import { Avatar } from '@/components/ui';

interface Story { id: string; author_id: string; image_path: string | null; text: string | null; bg_color: string | null; created_at: string;
  author: { username: string; avatar_path: string | null } | null }

/** Full-screen story viewer: tap right/left, 6 s per story, viewers list for the author, reply goes to DM. */
export default function StoryViewer() {
  const { userId } = useLocalSearchParams<{ userId: string }>();
  const { session } = useSession();
  const { settings } = useSettings();
  const t = useT();
  const [stories, setStories] = useState<Story[]>([]);
  const [i, setI] = useState(0);
  const [viewers, setViewers] = useState<{ username: string; reaction: string | null }[]>([]);
  const [reply, setReply] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mine = userId === session?.user.id;

  useEffect(() => {
    supabase.from('stories').select('id, author_id, image_path, text, bg_color, created_at, author:profiles!stories_author_profile_fk(username, avatar_path)')
      .eq('author_id', userId).gt('expires_at', new Date().toISOString()).order('created_at')
      .then(({ data }) => { const s = (data ?? []) as unknown as Story[]; setStories(s); if (!s.length && mine) router.replace('/story/new'); });
  }, [userId]);
  const cur = stories[i];
  useEffect(() => {
    if (!cur) return;
    if (!mine) supabase.from('story_views').upsert({ story_id: cur.id }).then(() => {}, () => {});
    else supabase.from('story_views').select('reaction, viewer:profiles!story_views_viewer_profile_fk(username)').eq('story_id', cur.id)
      .then(({ data }) => setViewers(((data ?? []) as unknown as { reaction: string | null; viewer: { username: string } }[]).map((v) => ({ username: v.viewer.username, reaction: v.reaction }))));
    timer.current = setTimeout(() => next(), 6000);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [cur?.id]);
  const next = () => (i < stories.length - 1 ? setI(i + 1) : router.back());
  const prev = () => (i > 0 ? setI(i - 1) : null);
  if (!cur) return <View style={{ flex: 1, backgroundColor: '#000' }} />;

  const sendReply = async (text: string) => {
    const { data } = await supabase.rpc('get_or_create_direct', { p_other: cur.author_id });
    if (data) await sendPayload(data as string, { t: 'text', text: `↩︎ story: ${text}` }).catch(() => {});
    setReply('');
  };
  return (
    <View style={{ flex: 1, backgroundColor: cur.bg_color ?? '#000' }}>
      {cur.image_path ? <Image source={{ uri: imageUrl(cur.image_path) }} style={{ position: 'absolute', width: '100%', height: '100%' }} resizeMode="contain" /> : null}
      {cur.text ? <View style={{ flex: 1, justifyContent: 'center', padding: space.xl }}>
        <Text style={{ color: '#fff', fontSize: 28, fontWeight: '800', textAlign: 'center', textShadowColor: '#000', textShadowRadius: 8 }}>{cur.text}</Text>
      </View> : null}
      <View style={{ position: 'absolute', inset: 0, flexDirection: 'row' } as never}>
        <Pressable style={{ flex: 1 }} onPress={prev} accessibilityLabel="Sebelumnya" />
        <Pressable style={{ flex: 2 }} onPress={next} accessibilityLabel="Berikutnya" />
      </View>
      <SafeAreaView style={{ position: 'absolute', top: 0, left: 0, right: 0, padding: space.md, gap: space.sm }}>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {stories.map((s, k) => <View key={s.id} style={{ flex: 1, height: 3, borderRadius: 2, backgroundColor: k <= i ? '#fff' : 'rgba(255,255,255,0.35)' }} />)}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Avatar path={cur.author?.avatar_path} name={cur.author?.username} size={32} />
          <Text style={{ color: '#fff', fontWeight: '700' }}>{cur.author?.username}</Text>
          <Text style={{ color: '#ddd' }}>{timeAgo(cur.created_at, settings.language)}</Text>
          <View style={{ flex: 1 }} />
          <Pressable onPress={() => router.back()} accessibilityLabel={t('common.close')}><Text style={{ color: '#fff', fontSize: 24 }}>✕</Text></Pressable>
        </View>
      </SafeAreaView>
      <SafeAreaView edges={['bottom']} style={{ position: 'absolute', bottom: 0, left: 0, right: 0, padding: space.md }}>
        {mine ? (
          <Text style={{ color: '#fff' }}>👁 {t('story.viewers', { n: viewers.length })}{viewers.length ? ': ' + viewers.map((v) => v.username + (v.reaction ? ` ${v.reaction}` : '')).join(', ') : ''}</Text>
        ) : (
          <View style={{ flexDirection: 'row', gap: space.sm, alignItems: 'center' }}>
            <TextInput value={reply} onChangeText={setReply} placeholder={t('story.reply')} accessibilityLabel={t('story.reply')} placeholderTextColor="#ccc" onFocus={() => timer.current && clearTimeout(timer.current)}
              onSubmitEditing={() => reply.trim() && sendReply(reply.trim())}
              style={{ flex: 1, color: '#fff', borderWidth: 1, borderColor: 'rgba(255,255,255,0.6)', borderRadius: 24, paddingHorizontal: space.md, minHeight: 44 }} />
            {['❤️', '😂', '🔥'].map((e) => (
              <Pressable key={e} onPress={() => supabase.from('story_views').upsert({ story_id: cur.id, reaction: e })} accessibilityLabel={e}>
                <Text style={{ fontSize: 26 }}>{e}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </SafeAreaView>
    </View>
  );
}
