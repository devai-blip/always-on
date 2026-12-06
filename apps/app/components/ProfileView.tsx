import { useCallback, useEffect, useState } from 'react';
import { FlatList, Image, Pressable, Text, View, useWindowDimensions } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { supabase, friendlyError } from '@/lib/supabase';
import { imageUrl } from '@/lib/config';
import { useSession } from '@/lib/session';
import { useSettings } from '@/lib/settings';
import { useT, timeAgo } from '@/lib/i18n';
import { block, follow, mute, postsByIds, shareLink, unblock, unfollow, type FullPost } from '@/lib/social';
import { makeStyles, radius, space, useColors } from '@/lib/theme';
import { Avatar, Body, Button, Empty, ErrorText, Gradient, IconButton, Segmented, useMenu } from './ui';
import { PostCard } from './PostCard';
import { VideoCard } from './VideoCard';
import { ReportSheet, type ReportTarget } from './ReportSheet';

interface P { id: string; username: string; display_name: string | null; bio: string | null; avatar_path: string | null; banner_path: string | null;
  links: string[]; is_private: boolean; is_verified: boolean; last_seen_at: string | null }
type Tab = 'posts' | 'shorts' | 'videos' | 'reposts' | 'saved';

export function ProfileView({ username, userId }: { username?: string; userId?: string }) {
  const t = useT();
  const c = useColors();
  const s = useS();
  const { session } = useSession();
  const { settings } = useSettings();
  const { width } = useWindowDimensions();
  const menu = useMenu();
  const [p, setP] = useState<P | null | undefined>(undefined);
  const [stats, setStats] = useState({ followers: 0, following: 0, posts: 0 });
  const [rel, setRel] = useState<{ following: 'active' | 'pending' | null; followsMe: boolean; blocked: boolean; notify: boolean }>({ following: null, followsMe: false, blocked: false, notify: false });
  const [tab, setTab] = useState<Tab>('posts');
  const [posts, setPosts] = useState<FullPost[]>([]);
  const [lastSeen, setLastSeen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const me = session?.user.id;
  const isMe = !!p && p.id === me;

  const load = useCallback(async () => {
    const q = supabase.from('profiles').select('id, username, display_name, bio, avatar_path, banner_path, links, is_private, is_verified, last_seen_at');
    const { data } = username ? await q.eq('username', username).maybeSingle() : await q.eq('id', userId ?? me ?? '').maybeSingle();
    setP((data as P) ?? null);
    if (!data) return;
    const [{ data: st }, { data: f1 }, { data: f2 }, { data: b }, { data: ls }] = await Promise.all([
      supabase.rpc('profile_stats', { p_user: data.id }),
      supabase.from('follows').select('status, notify').eq('follower_id', me!).eq('followee_id', data.id).maybeSingle(),
      supabase.from('follows').select('status').eq('follower_id', data.id).eq('followee_id', me!).eq('status', 'active').maybeSingle(),
      supabase.from('blocks').select('blocked_id').eq('blocker_id', me!).eq('blocked_id', data.id).maybeSingle(),
      supabase.rpc('last_seen', { p_user: data.id }),
    ]);
    if (st?.[0]) setStats({ followers: Number(st[0].followers), following: Number(st[0].following), posts: Number(st[0].posts) });
    setRel({ following: (f1?.status as 'active' | 'pending') ?? null, followsMe: !!f2, blocked: !!b, notify: !!f1?.notify });
    setLastSeen((ls as string | null) ?? null);
  }, [username, userId, me]);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  useEffect(() => {
    if (!p) return;
    (async () => {
      let ids: string[] = [];
      if (tab === 'saved') {
        ids = ((await supabase.from('bookmarks').select('post_id').eq('user_id', me!).eq('list', 'saved').order('created_at', { ascending: false }).limit(60)).data ?? []).map((x) => x.post_id);
      } else {
        const kinds = { posts: ['text', 'photo'], shorts: ['short_video'], videos: ['long_video'], reposts: ['repost'] }[tab];
        ids = ((await supabase.from('posts').select('id').eq('author_id', p.id).is('reply_to_id', null).in('kind', kinds)
          .order('published_at', { ascending: false }).limit(60)).data ?? []).map((x) => x.id);
      }
      setPosts(await postsByIds(ids));
    })();
  }, [p?.id, tab]);

  if (p === undefined) return null;
  if (p === null) return <Empty title={t('search.noResults')} />;
  const canSee = isMe || !p.is_private || rel.following === 'active';
  const online = lastSeen && Date.now() - new Date(lastSeen).getTime() < 120_000;

  const doFollow = async () => {
    setError(null);
    try {
      if (rel.following) await unfollow(p.id); else await follow(p.id);
      await load();
    } catch (e) { setError(friendlyError(e)); }
  };
  const message = async () => {
    const { data, error: e } = await supabase.rpc('get_or_create_direct', { p_other: p.id });
    if (e) setError(friendlyError(e)); else router.push(`/chat/${data}`);
  };
  const more = () => menu.open([
    { label: t('common.copyLink'), onPress: () => shareLink(`/u/${p.username}`) },
    ...(!isMe ? [
      { label: t('common.mute'), onPress: () => mute(p.id) },
      rel.blocked ? { label: t('common.unblock'), onPress: async () => { await unblock(p.id); load(); } }
        : { label: t('common.block'), danger: true, onPress: async () => { await block(p.id); load(); } },
      { label: t('common.report'), danger: true, onPress: () => setReportTarget({ type: 'user', id: p.id, userId: p.id }) },
    ] : []),
  ]);

  const header = (
    <View style={{ gap: space.md }}>
      {p.banner_path ? <Image source={{ uri: imageUrl(p.banner_path) }} style={s.banner} />
        : <Gradient colors={['#2B1B4A', '#FF8A2B', '#FFC23D']} style={[s.banner, { opacity: 0.9 }]} />}
      <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.lg, marginTop: -48, paddingHorizontal: space.sm }}>
        <Avatar path={p.avatar_path} name={p.display_name ?? p.username} size={96} ring />
        <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-around' }}>
          <Stat n={stats.posts} label={t('profile.posts')} />
          <Stat n={stats.followers} label={t('profile.followers')} onPress={() => router.push({ pathname: '/follows/[userId]', params: { userId: p.id, type: 'followers' } })} />
          <Stat n={stats.following} label={t('profile.following')} onPress={() => router.push({ pathname: '/follows/[userId]', params: { userId: p.id, type: 'following' } })} />
        </View>
      </View>
      <View style={{ gap: 2 }}>
        <Text style={s.name}>{p.display_name ?? p.username}{p.is_verified ? ' ✔︎' : ''}</Text>
        <Text style={s.meta}>@{p.username}{p.is_private ? ' · 🔒' : ''}{!isMe && lastSeen ? ` · ${online ? t('profile.online') : t('profile.lastSeen', { t: timeAgo(lastSeen, settings.language) })}` : ''}</Text>
        {p.bio ? <Body>{p.bio}</Body> : null}
        {p.links?.map((l) => <Text key={l} style={{ color: c.link }} numberOfLines={1}>{l}</Text>)}
      </View>
      <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
        {isMe ? (
          <>
            <Button small title={t('profile.edit')} variant="secondary" onPress={() => router.push('/settings/profile')} style={{ flex: 1 }} />
            <Button small title={t('profile.settings')} variant="secondary" onPress={() => router.push('/settings')} style={{ flex: 1 }} />
          </>
        ) : rel.blocked ? (
          <Button small title={t('common.unblock')} variant="secondary" onPress={async () => { await unblock(p.id); load(); }} style={{ flex: 1 }} />
        ) : (
          <>
            <Button small title={rel.following === 'active' ? t('profile.unfollow') : rel.following === 'pending' ? t('profile.requested') : rel.followsMe ? t('profile.followBack') : t('profile.follow')}
              variant={rel.following ? 'secondary' : 'primary'} onPress={doFollow} style={{ flex: 1 }} />
            <Button small title={t('profile.message')} variant="secondary" onPress={message} style={{ flex: 1 }} />
            {rel.following === 'active' ? (
              <IconButton label={t('watch.notify')} onPress={async () => {
                await supabase.from('follows').update({ notify: !rel.notify }).eq('follower_id', me!).eq('followee_id', p.id);
                setRel({ ...rel, notify: !rel.notify });
              }} icon={<Ionicons name={rel.notify ? 'notifications' : 'notifications-outline'} size={22} color={c.text} />} />
            ) : null}
          </>
        )}
        <IconButton label={t('common.more')} onPress={more} icon={<Ionicons name="ellipsis-horizontal" size={22} color={c.text} />} />
      </View>
      <ErrorText>{error}</ErrorText>
      {canSee ? <Segmented value={tab} onChange={setTab} options={[
        { value: 'posts', label: t('profile.posts') }, { value: 'shorts', label: t('profile.shorts') }, { value: 'videos', label: t('profile.videos') },
        { value: 'reposts', label: t('profile.reposts') }, ...(isMe ? [{ value: 'saved' as Tab, label: t('profile.saved') }] : [])]} /> : null}
    </View>
  );

  return (
    <>
      <FlatList
        key={tab === 'videos' && width >= 720 ? 'grid' : 'list'}
        data={canSee && !rel.blocked ? posts : []}
        keyExtractor={(x) => x.id}
        contentContainerStyle={{ padding: space.lg, gap: space.md, maxWidth: 720, width: '100%', alignSelf: 'center' }}
        ListHeaderComponent={header}
        ListEmptyComponent={<Empty title={rel.blocked ? t('profile.blocked') : !canSee ? t('profile.private') : t('common.empty')} />}
        renderItem={({ item }) => tab === 'videos' ? <VideoCard post={item} /> : <PostCard post={item} />}
      />
      {menu.element}
      <ReportSheet target={reportTarget} onClose={() => setReportTarget(null)} />
    </>
  );
}

function Stat({ n, label, onPress }: { n: number; label: string; onPress?: () => void }) {
  const s = useS();
  return (
    <Pressable onPress={onPress} disabled={!onPress} style={{ alignItems: 'center' }} accessibilityRole={onPress ? 'link' : undefined}>
      <Text style={s.statN}>{n}</Text>
      <Text style={s.meta}>{label}</Text>
    </Pressable>
  );
}

const useS = makeStyles((c) => ({
  banner: { width: '100%', aspectRatio: 3.2, borderRadius: radius.xl, backgroundColor: c.surfaceRaised },
  name: { color: c.text, fontSize: 20, fontWeight: '800' },
  meta: { color: c.textMuted, fontSize: 13 },
  statN: { color: c.text, fontSize: 18, fontWeight: '800' },
}));
