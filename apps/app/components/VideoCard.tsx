import { Image, Pressable, Text, View } from 'react-native';
import { router } from 'expo-router';
import { hlsUrl } from '@/lib/config';
import type { FullPost } from '@/lib/social';
import { useT, timeAgo } from '@/lib/i18n';
import { useSettings } from '@/lib/settings';
import { makeStyles, radius, space } from '@/lib/theme';
import { Avatar } from './ui';

export function VideoCard({ post }: { post: FullPost & { progress?: number } }) {
  const s = useS();
  const { settings } = useSettings();
  const t = useT();
  const m = post.media;
  const dur = m?.duration_ms ? `${Math.floor(m.duration_ms / 60000)}:${String(Math.floor((m.duration_ms % 60000) / 1000)).padStart(2, '0')}` : '';
  const poster = m?.poster_path ? hlsUrl(m.poster_path, (m as { hls_base_url?: string | null }).hls_base_url) : null;
  return (
    <Pressable style={{ flex: 1, gap: space.sm }} onPress={() => router.push(`/watch/${post.id}`)} accessibilityRole="link">
      <View style={s.thumb}>
        {poster ? <Image source={{ uri: poster }} style={{ width: '100%', height: '100%' }} resizeMode="cover" /> : null}
        {dur ? <Text style={s.dur}>{dur}</Text> : null}
        {post.progress ? <View style={[s.progress, { width: `${Math.min(100, post.progress * 100)}%` }]} /> : null}
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <Avatar path={post.author?.avatar_path} name={post.author?.username} size={36} />
        <View style={{ flex: 1 }}>
          <Text style={s.title} numberOfLines={2}>{post.title || post.body || '—'}</Text>
          <Text style={s.meta}>{post.author?.display_name ?? post.author?.username} · {t('post.views', { n: post.view_count })} · {timeAgo(post.published_at, settings.language)}</Text>
        </View>
      </View>
    </Pressable>
  );
}

const useS = makeStyles((c) => ({
  thumb: { aspectRatio: 16 / 9, backgroundColor: c.surfaceRaised, borderRadius: radius.md, overflow: 'hidden' },
  dur: { position: 'absolute', right: 6, bottom: 6, backgroundColor: 'rgba(0,0,0,0.75)', color: '#fff', fontSize: 12, paddingHorizontal: 4, borderRadius: 4 },
  progress: { position: 'absolute', left: 0, bottom: 0, height: 3, backgroundColor: c.live },
  title: { color: c.text, fontWeight: '600', fontSize: 15 },
  meta: { color: c.textMuted, fontSize: 12 },
}));
