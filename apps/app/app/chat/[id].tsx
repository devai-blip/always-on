import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import * as Clipboard from 'expo-clipboard';
import { supabase, friendlyError } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import {
  cachedMessages, loadMessages, onIncoming, pruneOlderThan, receipts, sendAttachment, sendPayload, typingChannel, type ChatMessage,
} from '@/lib/e2ee';
import { readBytes } from '@/lib/blob';
import { block } from '@/lib/social';
import { useT, timeAgo } from '@/lib/i18n';
import { useSettings } from '@/lib/settings';
import { radius, space, useColors } from '@/lib/theme';
import { Attachment } from '@/components/Attachment';
import { VoiceButton } from '@/components/VoiceButton';
import { Body, Button, Center, ErrorText, Gradient, IconButton, Loading, Notice, useMenu } from '@/components/ui';

interface Member { user_id: string; role: string; accepted: boolean; profile: { username: string; display_name: string | null; avatar_path: string | null } | null }
interface Conv { id: string; kind: 'direct' | 'group' | 'channel'; title: string | null; disappear_seconds: number | null; members: Member[] }
type Receipt = { user_id: string; delivered_at: string | null; read_at: string | null };
const EMOJI = ['👍', '❤️', '😂', '😮', '😢', '🙏'];

/** Chat bubble: mine in the brand gradient, theirs on a raised surface. */
function Bubble({ own, children }: { own: boolean; children: React.ReactNode }) {
  const c = useColors();
  const shape = { borderRadius: 20, borderBottomRightRadius: own ? 6 : 20, borderBottomLeftRadius: own ? 20 : 6, paddingHorizontal: 14, paddingVertical: 9, gap: 4 };
  return own
    ? <Gradient style={[shape, { boxShadow: '0 6px 18px rgba(255,122,47,0.25)' } as never]}>{children}</Gradient>
    : <View style={[shape, { backgroundColor: c.bubbleTheirs, borderWidth: 1, borderColor: c.border }]}>{children}</View>;
}

/** Message text with @mentions highlighted; a mention of me is bold. */
function RichText({ text, me, color, accent }: { text: string; me?: string; color: string; accent: string }) {
  const parts = text.split(/(@[a-z0-9_.]{3,30})/gi);
  return (
    <Text style={{ color, fontSize: 16 }} selectable>
      {parts.map((p, i) => (p.startsWith('@') && i % 2 === 1
        ? <Text key={i} style={{ color: accent, fontWeight: me && p.slice(1).toLowerCase() === me ? '800' : '600' }}>{p}</Text>
        : p))}
    </Text>
  );
}

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { session, e2ee } = useSession();
  const { settings } = useSettings();
  const me = session?.user.id;
  const t = useT();
  const c = useColors();
  const menu = useMenu();
  const [conv, setConv] = useState<Conv | null>(null);
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const [typing, setTyping] = useState<Record<string, number>>({});
  const [rcpt, setRcpt] = useState<Receipt[]>([]);
  const [search, setSearch] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const tc = useRef<ReturnType<typeof typingChannel> | null>(null);
  const list = useRef<FlatList<ChatMessage>>(null);

  const mine = conv?.members.find((m) => m.user_id === me);
  const isAdmin = mine?.role === 'owner' || mine?.role === 'admin';
  const canSend = !!conv && (conv.kind !== 'channel' || isAdmin) && mine?.accepted !== false;
  const nameOf = useCallback((uid: string | null) => {
    const m = conv?.members.find((x) => x.user_id === uid);
    return m?.profile?.display_name ?? m?.profile?.username ?? '…';
  }, [conv]);
  const title = conv ? (conv.kind === 'direct' ? nameOf(conv.members.find((m) => m.user_id !== me)?.user_id ?? null) : conv.title ?? 'Grup') : '';

  const refresh = useCallback(async () => {
    let list2 = await cachedMessages(id);
    if (conv?.disappear_seconds) {
      const cutoff = new Date(Date.now() - conv.disappear_seconds * 1000).toISOString();
      if (list2.some((m) => m.createdAt < cutoff)) { await pruneOlderThan(id, cutoff); list2 = list2.filter((m) => m.createdAt >= cutoff); }
    }
    setMsgs(list2);
  }, [id, conv?.disappear_seconds]);

  const loadConv = useCallback(async () => {
    const { data, error: e } = await supabase.from('conversations')
      .select('id, kind, title, disappear_seconds, members:conversation_members(user_id, role, accepted, profile:profiles!conversation_members_profile_fk(username, display_name, avatar_path))')
      .eq('id', id).maybeSingle();
    if (e || !data) { setError(friendlyError(e ?? new Error(t('common.error')))); return; }
    setConv(data as unknown as Conv);
  }, [id]);

  useEffect(() => { loadConv(); }, [loadConv]);
  useEffect(() => {
    if (e2ee !== 'ready' || !conv) return;
    cachedMessages(id).then(setMsgs);
    loadMessages(id).then(() => refresh()).catch((e) => setError(friendlyError(e)));
    supabase.rpc('mark_read', { p_conversation: id }).then(() => {}, () => {});
    const sync = () => receipts(id).then(setRcpt);
    sync();
    const off = onIncoming((m) => {
      if (m.conversationId !== id) return;
      refresh(); sync();
      supabase.rpc('mark_read', { p_conversation: id }).then(() => {}, () => {});
    });
    const timer = setInterval(sync, 15_000);
    tc.current = typingChannel(id, (u) => setTyping((x) => ({ ...x, [u]: Date.now() })));
    return () => { off(); clearInterval(timer); tc.current?.close(); };
  }, [e2ee, conv?.id, refresh]);
  useEffect(() => {
    const h = setInterval(() => setTyping((x) => Object.fromEntries(Object.entries(x).filter(([, ts]) => Date.now() - ts < 4000))), 1500);
    return () => clearInterval(h);
  }, []);

  const report = (skipped: { userId: string; reason: string }[]) => {
    if (!skipped.length) return;
    const changed = skipped.filter((s) => s.reason === 'identity-changed');
    setNotice(changed.length ? `⚠️ ${nameOf(changed[0].userId)}: ${t('chat.safety')}` : `${skipped.length} ${t('chat.waitingKey')}`);
  };
  const send = async () => {
    const body = text.trim();
    if (!body || sending) return;
    setSending(true); setError(null); setNotice(null); setText('');
    try {
      if (editing) { await sendPayload(id, { t: 'edit', target: editing.id, text: body }); setEditing(null); }
      else { report((await sendPayload(id, { t: 'text', text: body, replyTo: replyTo?.id })).skipped); setReplyTo(null); }
      await refresh();
    } catch (e) { setError(friendlyError(e)); setText(body); } finally { setSending(false); }
  };
  const sendFile = async (bytes: Uint8Array, mime: string, name: string, extra: Parameters<typeof sendAttachment>[4] = {}) => {
    setSending(true); setError(null);
    try { report((await sendAttachment(id, bytes, mime, name, { ...extra, replyTo: replyTo?.id })).skipped); setReplyTo(null); await refresh(); }
    catch (e) { setError(friendlyError(e)); } finally { setSending(false); }
  };
  const pickMedia = async (camera: boolean) => {
    const opts: ImagePicker.ImagePickerOptions = { mediaTypes: ['images', 'videos'], quality: 0.85 };
    const r = camera ? await ImagePicker.launchCameraAsync(opts) : await ImagePicker.launchImageLibraryAsync(opts);
    const a = r.assets?.[0];
    if (r.canceled || !a) return;
    const mime = a.mimeType ?? (a.type === 'video' ? 'video/mp4' : 'image/jpeg');
    await sendFile(await readBytes(a.uri), mime, a.fileName ?? (a.type === 'video' ? 'video.mp4' : 'foto.jpg'),
      { width: a.width, height: a.height, durationMs: a.duration ?? undefined });
  };
  const pickFile = async () => {
    const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    const a = r.assets?.[0];
    if (r.canceled || !a) return;
    await sendFile(await readBytes(a.uri), a.mimeType ?? 'application/octet-stream', a.name);
  };
  const call = async (kind: 'voice' | 'video') => {
    const { data, error: e } = await supabase.rpc('start_call', { p_conversation: id, p_kind: kind, p_transport: 'p2p' });
    if (e) setError(friendlyError(e)); else router.push(`/call/${(data as { id: string }).id}`);
  };
  const react = async (m: ChatMessage, emoji: string) => {
    const cur = me ? m.reactions?.[me] : undefined;
    await sendPayload(id, { t: 'reaction', target: m.id, emoji: cur === emoji ? null : emoji }).catch((e) => setError(friendlyError(e)));
    refresh();
  };
  const openMenu = (m: ChatMessage) => {
    if (m.deleted || !m.payload) return;
    const own = m.senderId === me;
    const p = m.payload;
    menu.open([
      ...(canSend ? [{ label: t('chat.reply'), onPress: () => setReplyTo(m) }] : []),
      { label: t('chat.react'), onPress: () => setTimeout(() => menu.open(EMOJI.map((e) => ({ label: e, onPress: () => react(m, e) }))), 50) },
      ...(p.t === 'text' ? [{ label: t('common.copyLink').split(' ')[0], onPress: () => Clipboard.setStringAsync(p.text) }] : []),
      { label: t('chat.forward'), onPress: () => router.push({ pathname: '/chat/pick', params: { from: id, msg: m.id } }) },
      ...(own && p.t === 'text' && Date.now() - new Date(m.createdAt).getTime() < 48 * 3600_000
        ? [{ label: t('chat.edit'), onPress: () => { setEditing(m); setText(p.text); } }] : []),
      ...(own || isAdmin ? [{ label: t('chat.deleteAll'), danger: true, onPress: async () => {
        if (own) await sendPayload(id, { t: 'delete', target: m.id }).catch(() => {});
        await supabase.rpc('delete_message_for_all', { p_message: m.id }).then(() => {}, () => {});
        refresh();
      } }] : []),
    ]);
  };

  const others = useMemo(() => rcpt.filter((r) => r.user_id !== me), [rcpt, me]);
  const tick = (m: ChatMessage) => {
    if (m.senderId !== me) return '';
    if (m.pending) return '🕓';
    if (!others.length) return '✓';
    if (others.every((r) => r.read_at && r.read_at >= m.createdAt)) return settings.read_receipts === false ? '✓✓' : '👁';
    if (others.every((r) => r.delivered_at && r.delivered_at >= m.createdAt)) return '✓✓';
    return '✓';
  };
  const shown = search ? msgs.filter((m) => m.payload?.t === 'text' && m.payload.text.toLowerCase().includes(search.toLowerCase())) : msgs;
  const typers = Object.keys(typing).filter((u) => u !== me);

  if (e2ee !== 'ready') {
    return <Center><Body>{t('device.instructions')}</Body><Button title={t('device.link')} onPress={() => router.push('/setup-device')} /></Center>;
  }
  if (!conv) return error ? <Center><ErrorText>{error}</ErrorText></Center> : <Loading />;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: c.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={90}>
      <Stack.Screen options={{
        headerTitle: () => (
          <Pressable onPress={() => router.push(`/chat/info/${id}`)} accessibilityRole="button" accessibilityLabel={t('chat.info')}>
            <Text style={{ color: c.text, fontWeight: '700', fontSize: 17 }} numberOfLines={1}>{title}</Text>
            <Text style={{ color: c.textMuted, fontSize: 12 }} numberOfLines={1}>
              {typers.length ? t('chat.typing', { name: nameOf(typers[0]) }) : conv.kind === 'direct' ? '🔒 E2E' : `${t('chat.members', { n: conv.members.length })} · 🔒`}
            </Text>
          </Pressable>
        ),
        headerRight: () => (
          <View style={{ flexDirection: 'row', gap: 4, marginRight: 8 }}>
            <IconButton label={t('chat.searchIn')} onPress={() => setSearch(search === null ? '' : null)} icon={<Ionicons name="search" size={22} color={c.text} />} />
            {conv.kind !== 'channel' && mine?.accepted !== false ? (
              <>
                <IconButton label={t('chat.call')} onPress={() => call('voice')} icon={<Ionicons name="call-outline" size={22} color={c.text} />} />
                <IconButton label={t('chat.video')} onPress={() => call('video')} icon={<Ionicons name="videocam-outline" size={24} color={c.text} />} />
              </>
            ) : null}
          </View>
        ),
      }} />
      {search !== null ? (
        <TextInput value={search} onChangeText={setSearch} autoFocus placeholder={t('chat.searchIn')} accessibilityLabel={t('chat.searchIn')} placeholderTextColor={c.textMuted}
          style={{ margin: space.sm, padding: space.sm, borderRadius: radius.md, backgroundColor: c.surface, color: c.text, minHeight: 44 }} />
      ) : null}
      <FlatList
        ref={list}
        data={shown}
        keyExtractor={(m) => m.id}
        onContentSizeChange={() => !search && list.current?.scrollToEnd({ animated: false })}
        contentContainerStyle={{ padding: space.md, gap: 6, maxWidth: 860, width: '100%', alignSelf: 'center' }}
        ListHeaderComponent={<View style={{ gap: space.sm, marginBottom: space.sm }}>
          <Text style={{ color: c.textMuted, textAlign: 'center', fontSize: 12 }}>{t('chat.e2e')}</Text>
          {conv.disappear_seconds ? <Text style={{ color: c.textMuted, textAlign: 'center', fontSize: 12 }}>⏱ {t('chat.disappearing')}: {Math.round(conv.disappear_seconds / 86400)} {settings.language === 'id' ? 'hari' : 'd'}</Text> : null}
        </View>}
        renderItem={({ item: m }) => {
          const own = m.senderId === me;
          const p = m.payload;
          const reply = p && 'replyTo' in p && p.replyTo ? msgs.find((x) => x.id === p.replyTo) : undefined;
          const reacts = Object.values(m.reactions ?? {});
          const counts = reacts.reduce<Record<string, number>>((a, e) => ({ ...a, [e]: (a[e] ?? 0) + 1 }), {});
          return (
            <Pressable onLongPress={() => openMenu(m)} delayLongPress={300} style={{ alignSelf: own ? 'flex-end' : 'flex-start', maxWidth: '82%' }}
              accessibilityHint={t('chat.react')}>
              {!own && conv.kind !== 'direct' ? <Text style={{ color: c.accentText, fontSize: 12, fontWeight: '700', marginLeft: 6 }}>{nameOf(m.senderId)}</Text> : null}
              <Bubble own={own}>
                {reply ? (
                  <View style={{ borderLeftWidth: 3, borderColor: c.accent, paddingLeft: 6, opacity: 0.85 }}>
                    <Text style={{ color: c.accentText, fontSize: 12, fontWeight: '700' }}>{nameOf(reply.senderId)}</Text>
                    <Text style={{ color: c.text, fontSize: 13 }} numberOfLines={2}>{reply.payload?.t === 'text' ? reply.payload.text : '📎'}</Text>
                  </View>
                ) : null}
                {p?.t === 'text' && p.forwarded ? <Text style={{ color: c.textMuted, fontSize: 12, fontStyle: 'italic' }}>↪ {t('chat.forwarded')}</Text> : null}
                {m.deleted ? <Text style={{ color: c.textMuted, fontStyle: 'italic' }}>{t('chat.deleted')}</Text>
                  : !p ? <Text style={{ color: c.textMuted, fontStyle: 'italic' }}>🔒 {t('chat.waitingKey')}</Text>
                  : p.t === 'text' ? <RichText text={p.text} me={mine?.profile?.username} color={own ? '#1A1203' : c.text} accent={own ? '#5A2A00' : c.accentText} />
                  : p.t === 'media' ? <><Attachment p={p} />{p.caption ? <Text style={{ color: c.text }}>{p.caption}</Text> : null}</>
                  : p.t === 'system' ? <Text style={{ color: c.textMuted }}>{p.text}</Text> : null}
                <Text style={{ color: own ? 'rgba(26,18,3,0.72)' : c.textMuted, fontSize: 11, alignSelf: 'flex-end' }}>
                  {m.edited ? `${t('chat.edited')} · ` : ''}{timeAgo(m.createdAt, settings.language)} {tick(m)}
                </Text>
              </Bubble>
              {reacts.length ? (
                <View style={{ flexDirection: 'row', gap: 4, alignSelf: own ? 'flex-end' : 'flex-start', marginTop: -4 }}>
                  {Object.entries(counts).map(([e, n]) => (
                    <Pressable key={e} onPress={() => react(m, e)} style={{ backgroundColor: c.surfaceRaised, borderRadius: 12, paddingHorizontal: 6, paddingVertical: 2 }}>
                      <Text style={{ color: c.text, fontSize: 13 }}>{e}{n > 1 ? ` ${n}` : ''}</Text>
                    </Pressable>
                  ))}
                </View>
              ) : null}
            </Pressable>
          );
        }}
      />
      {notice ? <View style={{ paddingHorizontal: space.md }}><Notice>{notice}</Notice></View> : null}
      <ErrorText>{error}</ErrorText>
      {mine?.accepted === false ? (
        <View style={{ padding: space.md, gap: space.sm, borderTopWidth: 1, borderColor: c.border }}>
          <Body>{t('chat.request', { name: nameOf(conv.members.find((m) => m.user_id !== me)?.user_id ?? null) })}</Body>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button title={t('chat.acceptRequest')} style={{ flex: 1 }} onPress={async () => { await supabase.rpc('accept_message_request', { p_conversation: id }); loadConv(); }} />
            <Button title={t('common.block')} variant="danger" style={{ flex: 1 }} onPress={async () => {
              const other = conv.members.find((m) => m.user_id !== me);
              if (other) await block(other.user_id);
              await supabase.from('conversation_members').delete().eq('conversation_id', id).eq('user_id', me!);
              router.back();
            }} />
          </View>
        </View>
      ) : !canSend ? (
        <Text style={{ color: c.textMuted, textAlign: 'center', padding: space.md }}>{t('chat.onlyAdmins')}</Text>
      ) : (
        <View style={{ borderTopWidth: 1, borderColor: c.border, padding: space.sm, gap: 4 }}>
          {replyTo || editing ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.sm }}>
              <Text style={{ color: c.accentText, flex: 1 }} numberOfLines={1}>
                {editing ? `✏️ ${t('chat.edit')}` : `↩ ${nameOf(replyTo!.senderId)}: ${replyTo!.payload?.t === 'text' ? replyTo!.payload.text : '📎'}`}
              </Text>
              <Pressable onPress={() => { setReplyTo(null); if (editing) { setEditing(null); setText(''); } }} accessibilityLabel={t('common.cancel')}>
                <Ionicons name="close" size={20} color={c.textMuted} />
              </Pressable>
            </View>
          ) : null}
          {conv.kind !== 'direct' && /(^|\s)@([a-z0-9_.]*)$/i.test(text) ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, paddingHorizontal: space.sm }}>
              {conv.members.filter((m) => m.user_id !== me && m.profile?.username
                && m.profile.username.startsWith((/@([a-z0-9_.]*)$/i.exec(text)?.[1] ?? '').toLowerCase())).slice(0, 6).map((m) => (
                <Pressable key={m.user_id} onPress={() => setText(text.replace(/@([a-z0-9_.]*)$/i, `@${m.profile!.username} `))}
                  style={{ backgroundColor: c.surfaceRaised, borderRadius: 16, paddingHorizontal: space.sm, paddingVertical: 6 }}>
                  <Text style={{ color: c.text }}>@{m.profile!.username}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: space.xs }}>
            <IconButton label={t('chat.photo')} onPress={() => menu.open([
              { label: `🖼 ${t('chat.photo')} / ${t('chat.video')}`, onPress: () => pickMedia(false) },
              { label: `📷 Kamera`, onPress: () => pickMedia(true) },
              { label: `📎 ${t('chat.file')}`, onPress: pickFile },
            ])} icon={<Ionicons name="add-circle-outline" size={28} color={c.textMuted} />} />
            <TextInput
              value={text}
              onChangeText={(v) => { setText(v); tc.current?.typing(); }}
              placeholder={t('chat.placeholder')}
              accessibilityLabel={t('chat.placeholder')}
              placeholderTextColor={c.textMuted}
              multiline
              maxLength={10000}
              onKeyPress={(e) => {
                const ne = e.nativeEvent as unknown as { key: string; shiftKey?: boolean };
                if (Platform.OS === 'web' && ne.key === 'Enter' && !ne.shiftKey) { (e as unknown as { preventDefault: () => void }).preventDefault(); send(); }
              }}
              style={{ flex: 1, minHeight: 44, maxHeight: 140, color: c.text, backgroundColor: c.surface, borderRadius: 22, paddingHorizontal: space.md, paddingTop: 12 }}
            />
            {text.trim() ? (
              <IconButton label={t('common.send')} onPress={send} icon={<Ionicons name="send" size={24} color={c.accentText} />} />
            ) : (
              <VoiceButton onDone={(bytes, mime, ms) => sendFile(bytes, mime, 'voice', { voice: true, durationMs: ms })} />
            )}
          </View>
        </View>
      )}
      {menu.element}
    </KeyboardAvoidingView>
  );
}
