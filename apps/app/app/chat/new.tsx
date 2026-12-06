import { useEffect, useRef, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { Stack, router } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { supabase, friendlyError } from '@/lib/supabase';
import { useT } from '@/lib/i18n';
import { space, useColors } from '@/lib/theme';
import { Avatar, Button, ErrorText, Input, Segmented } from '@/components/ui';

type Mode = 'direct' | 'group' | 'channel';
interface P { id: string; username: string; display_name: string | null; avatar_path: string | null }

export default function NewChat() {
  const t = useT();
  const c = useColors();
  const [mode, setMode] = useState<Mode>('direct');
  const [q, setQ] = useState('');
  const [people, setPeople] = useState<P[]>([]);
  const [picked, setPicked] = useState<P[]>([]);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const seq = useRef(0);
  useEffect(() => {
    // only the newest request may fill the list (an older, slower one must not wipe the results)
    const mine = ++seq.current;
    const show = (rows: P[]) => { if (mine === seq.current) setPeople(rows); };
    const h = setTimeout(async () => {
      if (q.trim().length < 2) {
        // suggestions: people I follow
        const { data: u } = await supabase.auth.getUser();
        const { data } = await supabase.from('follows').select('followee_id').eq('follower_id', u.user!.id).eq('status', 'active').limit(50);
        const ids = (data ?? []).map((x) => x.followee_id);
        const { data: ps } = ids.length ? await supabase.from('profiles').select('id, username, display_name, avatar_path').in('id', ids) : { data: [] };
        show((ps ?? []) as P[]);
        return;
      }
      const { data } = await supabase.rpc('search_profiles', { p_q: q.trim().replace(/^@/, ''), p_limit: 30 });
      show((data ?? []) as P[]);
    }, 250);
    return () => clearTimeout(h);
  }, [q]);

  const start = async (p?: P) => {
    setBusy(true); setError(null);
    try {
      if (mode === 'direct') {
        const { data, error: e } = await supabase.rpc('get_or_create_direct', { p_other: p!.id });
        if (e) throw e;
        router.replace(`/chat/${data}`);
      } else {
        const { data, error: e } = await supabase.rpc('create_group', { p_title: title.trim(), p_member_ids: picked.map((x) => x.id), p_kind: mode });
        if (e) throw e;
        router.replace(`/chat/${data}`);
      }
    } catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
  };
  const toggle = (p: P) => setPicked((cur) => (cur.some((x) => x.id === p.id) ? cur.filter((x) => x.id !== p.id) : [...cur, p]));
  return (
    <>
      <Stack.Screen options={{ title: mode === 'direct' ? t('chat.new') : mode === 'group' ? t('chat.newGroup') : t('chat.newChannel') }} />
      <FlatList
        data={people}
        keyExtractor={(p) => p.id}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={{ padding: space.lg, gap: space.sm, maxWidth: 720, width: '100%', alignSelf: 'center' }}
        ListHeaderComponent={<View style={{ gap: space.md, marginBottom: space.sm }}>
          <Segmented value={mode} onChange={setMode} options={[{ value: 'direct', label: 'Chat' }, { value: 'group', label: t('chat.groups') }, { value: 'channel', label: 'Channel' }]} />
          {mode !== 'direct' ? <Input value={title} onChangeText={setTitle} placeholder={mode === 'group' ? t('chat.groupName') : t('chat.channelName')} maxLength={100} /> : null}
          <Input value={q} onChangeText={setQ} placeholder={t('chat.username')} autoCapitalize="none" />
          {mode !== 'direct' ? (
            <>
              <Text style={{ color: c.textMuted }}>{picked.map((p) => '@' + p.username).join(', ') || t('chat.pickMembers')}</Text>
              <Button title={t('chat.create')} loading={busy} disabled={!title.trim()} onPress={() => start()} />
            </>
          ) : null}
          <ErrorText>{error}</ErrorText>
          <Text style={{ color: c.textMuted, fontSize: 12 }}>{t('chat.e2e')}</Text>
        </View>}
        renderItem={({ item }) => {
          const on = picked.some((x) => x.id === item.id);
          return (
            <Pressable onPress={() => (mode === 'direct' ? start(item) : toggle(item))} disabled={busy}
              style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.sm }}>
              <Avatar path={item.avatar_path} name={item.display_name ?? item.username} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: c.text, fontWeight: '700' }}>{item.display_name ?? item.username}</Text>
                <Text style={{ color: c.textMuted }}>@{item.username}</Text>
              </View>
              {mode !== 'direct' ? <Ionicons name={on ? 'checkmark-circle' : 'ellipse-outline'} size={24} color={on ? c.accent : c.textMuted} /> : null}
            </Pressable>
          );
        }}
      />
    </>
  );
}
