import { useCallback, useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { supabase, friendlyError } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import { appUrl, block, shareLink } from '@/lib/social';
import { confirmAsync } from '@/lib/confirm';
import { useT } from '@/lib/i18n';
import { space, useColors } from '@/lib/theme';
import { Avatar, Body, Button, Card, ChoiceRow, ErrorText, Input, LinkRow, Screen, Title, ToggleRow, useMenu } from '@/components/ui';

interface Member { user_id: string; role: string; profile: { username: string; display_name: string | null; avatar_path: string | null } | null }
interface Conv { id: string; kind: 'direct' | 'group' | 'channel'; title: string | null; description: string | null; disappear_seconds: number | null; members: Member[] }

export default function ChatInfo() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useT();
  const c = useColors();
  const { session } = useSession();
  const me = session?.user.id;
  const menu = useMenu();
  const [conv, setConv] = useState<Conv | null>(null);
  const [muted, setMuted] = useState(false);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [invite, setInvite] = useState<string | null>(null);
  const [approval, setApproval] = useState(false);
  const [requests, setRequests] = useState<{ user_id: string; username: string }[]>([]);
  const [add, setAdd] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const load = useCallback(async () => {
    const { data } = await supabase.from('conversations')
      .select('id, kind, title, description, disappear_seconds, members:conversation_members(user_id, role, profile:profiles!conversation_members_profile_fk(username, display_name, avatar_path))')
      .eq('id', id).maybeSingle();
    const cv = data as unknown as Conv | null;
    setConv(cv); setTitle(cv?.title ?? ''); setDesc(cv?.description ?? '');
    const { data: mine } = await supabase.from('conversation_members').select('muted_until').eq('conversation_id', id).eq('user_id', me!).maybeSingle();
    setMuted(!!mine?.muted_until && mine.muted_until > new Date().toISOString());
    const { data: rq } = await supabase.from('join_requests').select('user_id, p:profiles(username)').eq('conversation_id', id);
    setRequests(((rq ?? []) as unknown as { user_id: string; p: { username: string } }[]).map((r) => ({ user_id: r.user_id, username: r.p?.username })));
  }, [id]);
  useEffect(() => { load(); }, [load]);
  if (!conv) return null;
  const myRole = conv.members.find((m) => m.user_id === me)?.role;
  const admin = myRole === 'owner' || myRole === 'admin';
  const other = conv.kind === 'direct' ? conv.members.find((m) => m.user_id !== me) : undefined;
  const run = async (p: PromiseLike<{ error: unknown }>) => { setError(null); const { error: e } = await p; if (e) setError(friendlyError(e)); else load(); };

  const memberMenu = (m: Member) => {
    if (m.user_id === me) return;
    menu.open([
      { label: `@${m.profile?.username}`, onPress: () => router.push(`/u/${m.profile?.username}`) },
      { label: t('chat.safety'), onPress: () => router.push(`/safety/${m.user_id}`) },
      ...(admin && m.role !== 'owner' ? [
        m.role === 'admin'
          ? { label: t('chat.removeAdmin'), onPress: () => run(supabase.rpc('set_member_role', { p_conversation: id, p_user: m.user_id, p_role: conv.kind === 'channel' ? 'subscriber' : 'member' })) }
          : { label: t('chat.makeAdmin'), onPress: () => run(supabase.rpc('set_member_role', { p_conversation: id, p_user: m.user_id, p_role: 'admin' })) },
        { label: t('chat.remove'), danger: true, onPress: () => run(supabase.from('conversation_members').delete().eq('conversation_id', id).eq('user_id', m.user_id)) },
      ] : []),
    ]);
  };
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: t('chat.info') }} />
      {other ? (
        <Card style={{ alignItems: 'center', gap: space.sm }}>
          <Avatar path={other.profile?.avatar_path} name={other.profile?.display_name ?? other.profile?.username} size={80} />
          <Title>{other.profile?.display_name ?? other.profile?.username}</Title>
          <Body muted>@{other.profile?.username}</Body>
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button small variant="secondary" title={t('chat.safety')} onPress={() => router.push(`/safety/${other.user_id}`)} />
            <Button small variant="secondary" title="Profil" onPress={() => router.push(`/u/${other.profile?.username}`)} />
          </View>
        </Card>
      ) : (
        <Card style={{ gap: space.sm }}>
          {admin ? (
            <>
              <Input label={conv.kind === 'channel' ? t('chat.channelName') : t('chat.groupName')} value={title} onChangeText={setTitle} maxLength={100} />
              <Input label={t('profile.bio')} value={desc} onChangeText={setDesc} maxLength={500} multiline />
              <Button small title={saved ? t('common.done') : t('common.save')} onPress={async () => {
                const { error: e } = await supabase.from('conversations').update({ title: title.trim() || null, description: desc.trim() || null }).eq('id', id);
                if (e) setError(friendlyError(e)); else { setSaved(true); setTimeout(() => setSaved(false), 1500); }
              }} />
            </>
          ) : (
            <>
              <Title>{conv.title}</Title>
              {conv.description ? <Body>{conv.description}</Body> : null}
            </>
          )}
          <Body muted>{t('chat.members', { n: conv.members.length })} · 🔒 E2E</Body>
        </Card>
      )}

      <ToggleRow label={t('chat.muteChat')} value={muted} onChange={async (v) => {
        setMuted(v);
        await supabase.from('conversation_members').update({ muted_until: v ? new Date(Date.now() + 365 * 86400_000).toISOString() : null }).eq('conversation_id', id).eq('user_id', me!);
      }} />
      {conv.kind === 'direct' || admin ? (
        <ChoiceRow label={`⏱ ${t('chat.disappearing')}`} value={String(conv.disappear_seconds ?? 0)}
          options={[{ value: '0', label: t('common.off') }, { value: '86400', label: '24 jam' }, { value: '604800', label: '7 hari' }, { value: '7776000', label: '90 hari' }]}
          onChange={(v) => run(supabase.rpc('set_disappearing', { p_conversation: id, p_seconds: v === '0' ? null : Number(v) }))} />
      ) : null}

      {conv.kind !== 'direct' && admin ? (
        <Card style={{ gap: space.sm }}>
          <Body bold>{t('chat.invite')}</Body>
          <ToggleRow label={t('chat.approval')} value={approval} onChange={setApproval} />
          <Button small variant="secondary" title={t('chat.newInvite')} onPress={async () => {
            const { data, error: e } = await supabase.rpc('create_invite', { p_conversation: id, p_requires_approval: approval });
            if (e) setError(friendlyError(e)); else setInvite(appUrl(`/join/${data}`));
          }} />
          {invite ? (
            <View style={{ gap: space.xs }}>
              <Text selectable style={{ color: c.accentText }}>{invite}</Text>
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Button small variant="ghost" title={t('common.copyLink')} onPress={() => Clipboard.setStringAsync(invite)} />
                <Button small variant="ghost" title={t('common.share')} onPress={() => shareLink(invite.replace(appUrl(''), ''), conv.title ?? '')} />
              </View>
            </View>
          ) : null}
          <Input value={add} onChangeText={setAdd} placeholder={`${t('chat.addMembers')} (@username)`} autoCapitalize="none"
            onSubmitEditing={async () => {
              const { data: p } = await supabase.from('profiles').select('id').eq('username', add.trim().replace(/^@/, '').toLowerCase()).maybeSingle();
              if (!p) { setError(t('search.noResults')); return; }
              await run(supabase.rpc('add_members', { p_conversation: id, p_member_ids: [p.id] })); setAdd('');
            }} />
          {requests.length ? <Body bold>{t('chat.joinRequests')}</Body> : null}
          {requests.map((r) => (
            <View key={r.user_id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
              <Text style={{ color: c.text, flex: 1 }}>@{r.username}</Text>
              <Button small title={t('profile.accept')} onPress={() => run(supabase.rpc('decide_join_request', { p_conversation: id, p_user: r.user_id, p_approve: true }))} />
              <Button small variant="secondary" title={t('profile.decline')} onPress={() => run(supabase.rpc('decide_join_request', { p_conversation: id, p_user: r.user_id, p_approve: false }))} />
            </View>
          ))}
        </Card>
      ) : null}

      {conv.kind !== 'direct' ? (
        <Card style={{ gap: 2 }}>
          <Body bold>{t('chat.members', { n: conv.members.length })}</Body>
          {conv.members.map((m) => (
            <Pressable key={m.user_id} onPress={() => memberMenu(m)} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm }}>
              <Avatar path={m.profile?.avatar_path} name={m.profile?.display_name ?? m.profile?.username} size={36} />
              <Text style={{ color: c.text, flex: 1 }}>{m.profile?.display_name ?? m.profile?.username}{m.user_id === me ? ' (kamu)' : ''}</Text>
              {m.role === 'owner' || m.role === 'admin' ? <Text style={{ color: c.accentText, fontSize: 12 }}>{m.role}</Text> : null}
            </Pressable>
          ))}
        </Card>
      ) : null}

      <ErrorText>{error}</ErrorText>
      {other ? <LinkRow danger label={t('common.block')} onPress={async () => {
        if (await confirmAsync(t('common.block'), `@${other.profile?.username}`, t('common.block'))) { await block(other.user_id); router.replace('/(tabs)/chats'); }
      }} /> : null}
      <LinkRow danger label={t('chat.leave')} onPress={async () => {
        if (!(await confirmAsync(t('chat.leave'), conv.title ?? '', t('chat.leave')))) return;
        await supabase.from('conversation_members').delete().eq('conversation_id', id).eq('user_id', me!);
        router.replace('/(tabs)/chats');
      }} />
      {menu.element}
    </Screen>
  );
}
