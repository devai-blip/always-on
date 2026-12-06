import { useState } from 'react';
import { Image, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { supabase, friendlyError } from '@/lib/supabase';
import { hlsUrl, imageUrl } from '@/lib/config';
import { useSession } from '@/lib/session';
import { useSettings } from '@/lib/settings';
import { useT, timeAgo } from '@/lib/i18n';
import { block, hiddenByWords, mute, react, repost, shareLink, toggleSave, type FullPost } from '@/lib/social';
import { family, makeStyles, radius, space, useColors } from '@/lib/theme';
import { confirmAsync } from '@/lib/confirm';
import { Avatar, Body, useMenu } from './ui';
import { VideoPlayer } from './VideoPlayer';
import { ReportSheet, type ReportTarget } from './ReportSheet';

export function PostCard({ post: initial, onChanged, compact }: { post: FullPost; onChanged?: () => void; compact?: boolean }) {
  const t = useT();
  const c = useColors();
  const s = useStyles();
  const { session } = useSession();
  const { settings } = useSettings();
  const menu = useMenu();
  const [post, setPost] = useState(initial);
  const [reveal, setReveal] = useState(false);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const shown = post.kind === 'repost' && post.repost_of ? post.repost_of : post;
  const mine = shown.author_id === session?.user.id;
  if (hiddenByWords(shown.body, settings.hidden_words)) return null;
  const sensitive = shown.is_sensitive && settings.hide_sensitive && !reveal && !mine;

  const doReact = async (kind: 'like' | 'dislike') => {
    const cur = shown.my_reaction;
    const next = cur === kind ? null : kind;
    const upd = { ...shown, my_reaction: next,
      like_count: shown.like_count + (next === 'like' ? 1 : 0) - (cur === 'like' ? 1 : 0),
      dislike_count: shown.dislike_count + (next === 'dislike' ? 1 : 0) - (cur === 'dislike' ? 1 : 0) };
    setPost(post.kind === 'repost' ? { ...post, repost_of: upd } : upd);
    await react(shown.id, kind, cur).catch(() => setPost(post));
  };
  const doSave = async () => {
    const upd = { ...shown, saved: !shown.saved };
    setPost(post.kind === 'repost' ? { ...post, repost_of: upd } : upd);
    await toggleSave(shown.id, !!shown.saved).catch(() => setPost(post));
  };
  const more = () => menu.open([
    { label: t('common.copyLink'), onPress: () => shareLink(`/post/${shown.id}`) },
    { label: t('post.sendToChat'), onPress: () => router.push({ pathname: '/chat/pick', params: { text: `/post/${shown.id}` } }) },
    { label: t('post.quote'), onPress: () => router.push({ pathname: '/compose', params: { quote: shown.id } }) },
    ...(mine ? [{ label: t('post.delete'), danger: true, onPress: async () => {
      if (await confirmAsync(t('post.delete'), '', t('common.delete'))) { await supabase.from('posts').delete().eq('id', shown.id); onChanged?.(); }
    } }] : [
      { label: t('common.report'), onPress: () => setReportTarget({ type: shown.reply_to_id ? 'comment' : 'post', id: shown.id, userId: shown.author_id }) },
      { label: `${t('common.mute')} @${shown.author?.username}`, onPress: async () => { await mute(shown.author_id); onChanged?.(); } },
      { label: `${t('common.block')} @${shown.author?.username}`, danger: true, onPress: async () => { await block(shown.author_id); onChanged?.(); } },
    ]),
  ]);

  return (
    <View style={[s.card, compact && { borderWidth: 0, backgroundColor: 'transparent', paddingHorizontal: 0 }]}>
      {post.kind === 'repost' ? (
        <Text style={s.meta}><Ionicons name="repeat" size={13} /> {t('post.reposted', { name: post.author?.display_name ?? post.author?.username ?? '' })}</Text>
      ) : null}
      <View style={s.head}>
        <Pressable onPress={() => router.push(`/u/${shown.author?.username}`)} style={s.head} accessibilityRole="link">
          <Avatar path={shown.author?.avatar_path} name={shown.author?.display_name ?? shown.author?.username} size={42} />
          <View>
            <Text style={s.name}>{shown.author?.display_name ?? shown.author?.username}{shown.author?.is_verified ? ' ✔︎' : ''}</Text>
            <Text style={s.meta}>@{shown.author?.username} · {timeAgo(shown.published_at ?? shown.created_at, settings.language)}
              {shown.visibility !== 'public' ? ` · ${shown.visibility}` : ''}</Text>
          </View>
        </Pressable>
        <View style={{ flex: 1 }} />
        <Pressable onPress={more} accessibilityLabel={t('common.more')} hitSlop={10}><Ionicons name="ellipsis-horizontal" size={20} color={c.textMuted} /></Pressable>
      </View>
      {sensitive ? (
        <Pressable onPress={() => setReveal(true)} style={s.sensitive} accessibilityRole="button">
          <Ionicons name="eye-off" size={22} color={c.textMuted} />
          <Text style={s.meta}>{t('feed.sensitive')} · {t('feed.show')}</Text>
        </Pressable>
      ) : (
        <Pressable onPress={() => router.push(`/post/${shown.id}`)} disabled={compact}>
          {shown.title ? <Text style={[s.name, { fontSize: 17 }]}>{shown.title}</Text> : null}
          {shown.body ? <Body>{shown.body}</Body> : null}
          <PostMedia post={shown} />
          {shown.quote_of ? (
            <View style={[s.card, { marginTop: space.sm }]}>
              <Text style={s.name}>{shown.quote_of.author?.display_name ?? shown.quote_of.author?.username}</Text>
              <Body numberOfLines={4}>{shown.quote_of.body ?? ''}</Body>
            </View>
          ) : null}
        </Pressable>
      )}
      <View style={s.actions}>
        <Action icon={shown.my_reaction === 'like' ? 'heart' : 'heart-outline'} active={shown.my_reaction === 'like'} activeColor={c.live}
          count={shown.hide_like_count && !mine ? undefined : shown.like_count} label={t('post.like')} onPress={() => doReact('like')} />
        {shown.kind === 'long_video' ? (
          <Action icon={shown.my_reaction === 'dislike' ? 'thumbs-down' : 'thumbs-down-outline'} active={shown.my_reaction === 'dislike'}
            label={t('post.dislike')} onPress={() => doReact('dislike')} />
        ) : null}
        <Action icon="chatbubble-outline" count={shown.comment_count} label={t('post.comment')} onPress={() => router.push(`/post/${shown.id}`)} />
        <Action icon="repeat" count={shown.repost_count} label={t('post.repost')} onPress={async () => {
          try { await repost(shown.id); onChanged?.(); } catch (e) { alertMsg(friendlyError(e)); }
        }} />
        <Action icon={shown.saved ? 'bookmark' : 'bookmark-outline'} active={shown.saved} label={t('post.save')} onPress={doSave} />
        <Action icon="share-outline" label={t('common.share')} onPress={() => shareLink(`/post/${shown.id}`)} />
      </View>
      {menu.element}
      <ReportSheet target={reportTarget} onClose={() => setReportTarget(null)} />
    </View>
  );
}

function alertMsg(m: string) { if (typeof window !== 'undefined' && 'alert' in window) window.alert(m); }

function Action({ icon, count, label, onPress, active, activeColor }: {
  icon: keyof typeof Ionicons.glyphMap; count?: number; label: string; onPress: () => void; active?: boolean; activeColor?: string;
}) {
  const c = useColors();
  const col = active ? activeColor ?? c.accent : c.textMuted;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} hitSlop={6}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 7, paddingHorizontal: 10, marginRight: 4,
        borderRadius: 999, backgroundColor: active ? 'rgba(255,90,95,0.12)' : pressed ? c.surfaceRaised : 'transparent', transform: [{ scale: pressed ? 0.94 : 1 }] })}>
      <Ionicons name={icon} size={20} color={col} />
      {count !== undefined && count > 0 ? <Text style={{ color: col, fontSize: 13, fontWeight: '700' }}>{count}</Text> : null}
    </Pressable>
  );
}

export function PostMedia({ post }: { post: FullPost }) {
  const { width } = useWindowDimensions();
  const items = [...(post.post_media ?? [])].sort((a, b) => a.position - b.position);
  const m = post.media;
  const w = Math.min(width - 32, 688);
  if (m) {
    if (m.status !== 'ready' || !m.hls_path) return <Body muted>{m.status === 'failed' ? 'Video gagal diproses.' : 'Video sedang diproses…'}</Body>;
    const vertical = (m.height ?? 0) > (m.width ?? 0);
    return (
      <VideoPlayer src={hlsUrl(m.hls_path, (m as { hls_base_url?: string | null }).hls_base_url)} poster={m.poster_path ? hlsUrl(m.poster_path, (m as { hls_base_url?: string | null }).hls_base_url) : undefined}
        style={{ width: vertical ? Math.min(w, 360) : w, aspectRatio: vertical ? 9 / 16 : 16 / 9, borderRadius: radius.md, marginTop: space.sm, alignSelf: 'center' }} />
    );
  }
  if (!items.length) return null;
  return (
    <ScrollView horizontal pagingEnabled showsHorizontalScrollIndicator={items.length > 1} style={{ marginTop: space.sm }}>
      {items.map((it) => it.image_path ? (
        <Image key={it.position} source={{ uri: imageUrl(it.image_path) }} accessibilityLabel={it.alt ?? undefined}
          style={{ width: w, aspectRatio: it.width && it.height ? Math.max(0.8, Math.min(1.91, it.width / it.height)) : 1, borderRadius: radius.md, marginRight: items.length > 1 ? space.sm : 0 }} resizeMode="cover" />
      ) : null)}
    </ScrollView>
  );
}

const useStyles = makeStyles((c) => ({
  card: { backgroundColor: c.surface, borderRadius: radius.xl, padding: space.lg, gap: space.md, borderWidth: 1, borderColor: c.border, boxShadow: '0 8px 30px rgba(0,0,0,0.18)' } as never,
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  name: { color: c.text, fontWeight: '800', fontSize: 15, fontFamily: family },
  meta: { color: c.textMuted, fontSize: 13, fontFamily: family },
  actions: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginLeft: -10, marginBottom: -6 },
  sensitive: { alignItems: 'center', justifyContent: 'center', gap: space.sm, padding: space.xl, backgroundColor: c.surfaceRaised, borderRadius: radius.md },
}));
