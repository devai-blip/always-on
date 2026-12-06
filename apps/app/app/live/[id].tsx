import { useEffect, useRef, useState } from 'react';
import { FlatList, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import { useT } from '@/lib/i18n';
import { radius, space, useColors } from '@/lib/theme';
import { P2PRoom } from '@/components/P2PRoom';
import { Button, Center, ErrorText, Loading } from '@/components/ui';
import type { LiveStream } from '@/lib/types';

interface Line { id: string; body: string; author_id: string; author?: { username: string | null } | null }

export default function LiveRoom() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useT();
  const c = useColors();
  const { session } = useSession();
  const { width } = useWindowDimensions();
  const [live, setLive] = useState<LiveStream | null | undefined>(undefined);
  const isHost = !!live && live.host_id === session?.user.id;

  useEffect(() => {
    supabase.from('live_streams').select('*').eq('id', id).maybeSingle().then(({ data }) => setLive((data as LiveStream) ?? null));
    const ch = supabase.channel(`live-row:${id}`).on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'live_streams', filter: `id=eq.${id}` },
      (p) => setLive(p.new as LiveStream)).subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [id]);
  const leave = async () => {
    if (isHost) await supabase.rpc('end_live', { p_live: id });
    if (router.canGoBack()) router.back(); else router.replace('/live');
  };
  if (live === undefined) return <Loading />;
  if (!live || live.status === 'ended') return <Center><Text style={{ color: c.textMuted }}>{t('live.ended')}</Text><Button title={t('common.back')} variant="secondary" onPress={leave} /></Center>;
  const wide = width >= 900;
  return (
    <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column', backgroundColor: c.bg }}>
      <Stack.Screen options={{ title: `${live.status === 'live' ? '● ' : ''}${live.title}` }} />
      <View style={{ flex: wide ? 3 : 2 }}>
        {isHost ? (
          <P2PRoom topic={`live:${live.id}`} mode="host" video maxPeers={20} leaveLabel={t('live.end')} onLeave={leave}
            onLocalReady={() => supabase.rpc('go_live', { p_live: live.id })} onPeers={(n) => supabase.rpc('set_live_viewers', { p_live: live.id, p_count: n })} />
        ) : live.status === 'live' ? (
          <P2PRoom topic={`live:${live.id}`} mode="viewer" video allowUser={(u) => u === live.host_id} onLeave={leave} />
        ) : <Center><Loading /><Text style={{ color: c.textMuted }}>{t('live.waitingHost')}</Text></Center>}
      </View>
      <LiveChat liveId={live.id} viewers={live.viewer_count} canChat={live.status === 'live'} isHost={isHost} />
    </View>
  );
}

function LiveChat({ liveId, viewers, canChat, isHost }: { liveId: string; viewers: number; canChat: boolean; isHost: boolean }) {
  const t = useT();
  const c = useColors();
  const [lines, setLines] = useState<Line[]>([]);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const list = useRef<FlatList<Line>>(null);
  useEffect(() => {
    supabase.from('live_chat_messages').select('id, body, author_id, author:profiles!live_chat_messages_author_profile_fk(username)').eq('live_id', liveId)
      .order('created_at', { ascending: false }).limit(50).then(({ data }) => setLines(((data as unknown as Line[]) ?? []).reverse()));
    const ch = supabase.channel(`live-chat:${liveId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'live_chat_messages', filter: `live_id=eq.${liveId}` }, async (p) => {
        const row = p.new as Line;
        const { data } = await supabase.from('profiles').select('username').eq('id', row.author_id).maybeSingle();
        setLines((prev) => [...prev.slice(-199), { ...row, author: data }]);
      })
      .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'live_chat_messages' }, (p) => setLines((prev) => prev.filter((l) => l.id !== (p.old as { id: string }).id)))
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, [liveId]);
  const send = async () => {
    if (!text.trim()) return;
    setError(null);
    const { error: e } = await supabase.from('live_chat_messages').insert({ live_id: liveId, body: text.trim() });
    if (e) setError(friendlyError(e)); else setText('');
  };
  return (
    <View style={{ flex: 1, minWidth: 280, padding: space.md, gap: space.sm, borderLeftWidth: 1, borderColor: c.border }}>
      <Text style={{ color: c.textMuted, textAlign: 'center' }}>{t('live.watching', { n: viewers })}</Text>
      <FlatList ref={list} data={lines} keyExtractor={(l) => l.id} onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
        renderItem={({ item }) => (
          <Text style={{ color: c.text, paddingVertical: 2 }} onLongPress={isHost ? () => { supabase.from('live_chat_messages').delete().eq('id', item.id); } : undefined}>
            <Text style={{ fontWeight: '700' }}>{item.author?.username ?? '…'} </Text>{item.body}
          </Text>
        )} />
      <ErrorText>{error}</ErrorText>
      <View style={{ flexDirection: 'row', gap: space.sm }}>
        <TextInput style={{ flex: 1, minHeight: 44, color: c.text, backgroundColor: c.surface, borderRadius: radius.md, paddingHorizontal: space.md }}
          value={text} onChangeText={setText} editable={canChat} maxLength={300} placeholder={canChat ? t('live.chat') : t('live.chatClosed')} accessibilityLabel={t('live.chat')}
          placeholderTextColor={c.textMuted} onSubmitEditing={send} />
        <Button title={t('common.send')} onPress={send} disabled={!canChat || !text.trim()} />
      </View>
    </View>
  );
}
