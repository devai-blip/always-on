import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { router, useFocusEffect, useNavigation } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { supabase } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import { cachedMessages, onIncoming } from '@/lib/e2ee';
import { CONVERSATION_SELECT, conversationTitle } from '@/lib/conversations';
import { useT, timeAgo } from '@/lib/i18n';
import { useSettings } from '@/lib/settings';
import { radius, space, useColors } from '@/lib/theme';
import { Empty, IconButton, Segmented, useMenu } from '@/components/ui';
import type { Conversation } from '@/lib/types';

type Filter = 'all' | 'unread' | 'groups' | 'requests' | 'archived';
type Row = Conversation & { mine?: { last_read_at: string | null; pinned: boolean; archived: boolean; accepted: boolean; muted_until: string | null }; preview?: string; lastMine?: boolean };

export default function Chats() {
  const t = useT();
  const c = useColors();
  const nav = useNavigation();
  const { session } = useSession();
  const { settings } = useSettings();
  const menu = useMenu();
  const [items, setItems] = useState<Row[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const me = session?.user.id;

  const load = useCallback(async () => {
    const [{ data }, { data: mine }] = await Promise.all([
      supabase.from('conversations').select(CONVERSATION_SELECT).order('last_message_at', { ascending: false, nullsFirst: false }).limit(200),
      supabase.from('conversation_members').select('conversation_id, last_read_at, pinned, archived, accepted, muted_until').eq('user_id', me!),
    ]);
    const mm = new Map((mine ?? []).map((m) => [m.conversation_id, m]));
    const rows: Row[] = [];
    for (const conv of (data ?? []) as unknown as Conversation[]) {
      const last = (await cachedMessages(conv.id)).filter((m) => m.payload).at(-1);
      const p = last?.payload;
      rows.push({ ...conv, mine: mm.get(conv.id), lastMine: last?.senderId === me, preview: p?.t === 'text' ? p.text : p?.t === 'media' ? (p.voice ? '🎤' : p.mime.startsWith('image/') ? '📷' : p.mime.startsWith('video/') ? '🎬' : '📎') : undefined });
    }
    setItems(rows);
  }, [me]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  useEffect(() => onIncoming(() => { load(); }), [load]);
  useEffect(() => {
    nav.setOptions({ headerRight: () => (
      <IconButton label={t('chat.new')} style={{ marginRight: 12 }} onPress={() => router.push('/chat/new')} icon={<Ionicons name="create-outline" size={24} color={c.text} />} />
    ) });
  }, [nav, c, t]);

  const unread = (r: Row) => !r.lastMine && !!r.last_message_at && (!r.mine?.last_read_at || r.last_message_at > r.mine.last_read_at);
  const shown = items.filter((r) => {
    if (filter === 'archived') return r.mine?.archived;
    if (r.mine?.archived) return false;
    if (filter === 'requests') return r.mine && !r.mine.accepted;
    if (r.mine && !r.mine.accepted) return false;
    if (filter === 'unread') return unread(r);
    if (filter === 'groups') return r.kind !== 'direct';
    return true;
  }).sort((a, b) => Number(!!b.mine?.pinned) - Number(!!a.mine?.pinned));

  const setFlag = async (r: Row, patch: Record<string, unknown>) => {
    await supabase.from('conversation_members').update(patch).eq('conversation_id', r.id).eq('user_id', me!);
    load();
  };
  return (
    <>
      <FlatList
        data={shown}
        keyExtractor={(r) => r.id}
        contentContainerStyle={{ padding: space.lg, gap: space.sm, maxWidth: 720, width: '100%', alignSelf: 'center' }}
        ListHeaderComponent={<View style={{ marginBottom: space.sm }}><Segmented value={filter} onChange={setFilter} options={[
          { value: 'all', label: t('chat.all') }, { value: 'unread', label: t('chat.unread') }, { value: 'groups', label: t('chat.groups') },
          { value: 'requests', label: t('chat.requests') }, { value: 'archived', label: t('chat.archived') }]} /></View>}
        ListEmptyComponent={<Empty title={t('chat.empty')} />}
        renderItem={({ item: r }) => (
          <Pressable onPress={() => router.push(`/chat/${r.id}`)} onLongPress={() => menu.open([
            { label: r.mine?.pinned ? t('chat.unpin') : t('chat.pin'), onPress: () => setFlag(r, { pinned: !r.mine?.pinned }) },
            { label: r.mine?.archived ? t('chat.unarchive') : t('chat.archive'), onPress: () => setFlag(r, { archived: !r.mine?.archived }) },
            { label: r.mine?.muted_until ? t('common.unmute') : t('chat.muteChat'), onPress: () => setFlag(r, { muted_until: r.mine?.muted_until ? null : new Date(Date.now() + 365 * 86400_000).toISOString() }) },
          ])} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, backgroundColor: c.surface, borderRadius: radius.lg }}>
            <View style={{ width: 46, height: 46, borderRadius: 23, backgroundColor: c.surfaceRaised, alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name={r.kind === 'direct' ? 'person' : r.kind === 'channel' ? 'megaphone' : 'people'} size={20} color={c.text} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.text, fontSize: 16, fontWeight: unread(r) ? '800' : '600' }} numberOfLines={1}>
                {r.mine?.pinned ? '📌 ' : ''}{conversationTitle(r, me)}{r.mine?.muted_until ? ' 🔕' : ''}
              </Text>
              <Text style={{ color: c.textMuted, fontSize: 13 }} numberOfLines={1}>🔒 {r.preview ?? (r.kind === 'channel' ? 'Channel' : '')}</Text>
            </View>
            <View style={{ alignItems: 'flex-end', gap: 4 }}>
              {r.last_message_at ? <Text style={{ color: c.textMuted, fontSize: 12 }}>{timeAgo(r.last_message_at, settings.language)}</Text> : null}
              {unread(r) ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: c.accent }} /> : null}
            </View>
          </Pressable>
        )}
      />
      {menu.element}
    </>
  );
}
