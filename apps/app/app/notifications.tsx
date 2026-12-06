import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';
import { Stack, router, useFocusEffect } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { enablePush, pushEnabled, pushSupported } from '@/lib/push';
import { useT, timeAgo, type TKey } from '@/lib/i18n';
import { useSettings } from '@/lib/settings';
import { space, useColors } from '@/lib/theme';
import { Avatar, Body, Button, Empty, ErrorText, Notice } from '@/components/ui';

interface N { id: string; type: string; body: string | null; read_at: string | null; created_at: string; post_id: string | null;
  conversation_id: string | null; call_id: string | null; live_id: string | null; actor_id: string | null;
  actor: { username: string; display_name: string | null; avatar_path: string | null } | null }

const VERB: Record<string, TKey> = { follow: 'profile.followers', follow_request: 'profile.requests', like: 'post.like', comment: 'post.comment',
  mention: 'post.comment', repost: 'post.repost', message: 'tabs.chats', call: 'chat.call', live: 'tabs.live', follow_accept: 'profile.following',
  story_reaction: 'story.reply', report_update: 'common.report', system: 'settings.title' };

export default function Notifications() {
  const t = useT();
  const c = useColors();
  const { settings } = useSettings();
  const [items, setItems] = useState<N[]>([]);
  const [push, setPush] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from('notifications').select('*, actor:profiles(username, display_name, avatar_path)').order('created_at', { ascending: false }).limit(100);
    setItems((data ?? []) as unknown as N[]);
  }, []);
  useFocusEffect(useCallback(() => { load(); pushEnabled().then(setPush); }, [load]));
  useEffect(() => () => { supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null).then(() => {}, () => {}); }, []);
  const open = (n: N) => {
    if (n.type === 'follow_request') router.push('/requests');
    else if (n.call_id) router.push(`/call/${n.call_id}`);
    else if (n.live_id) router.push(`/live/${n.live_id}`);
    else if (n.conversation_id) router.push(`/chat/${n.conversation_id}`);
    else if (n.post_id) router.push(`/post/${n.post_id}`);
    else if (n.actor) router.push(`/u/${n.actor.username}`);
  };
  return (
    <>
      <Stack.Screen options={{ title: t('notif.title') }} />
      <FlatList
        data={items}
        keyExtractor={(n) => n.id}
        contentContainerStyle={{ padding: space.lg, gap: space.sm, maxWidth: 720, width: '100%', alignSelf: 'center' }}
        ListHeaderComponent={<View style={{ gap: space.sm, marginBottom: space.sm }}>
          {push === false ? (pushSupported() ? <Button title={t('notif.enablePush')} onPress={async () => {
            setError(null);
            try { await enablePush(); setPush(true); } catch (e) { setError(friendlyError(e)); }
          }} /> : <Body muted>{t('notif.pushUnsupported')}</Body>) : push ? <Notice>{t('notif.pushOn')}</Notice> : null}
          <ErrorText>{error}</ErrorText>
        </View>}
        ListEmptyComponent={<Empty title={t('notif.empty')} />}
        renderItem={({ item: n }) => (
          <Pressable onPress={() => open(n)} style={{ flexDirection: 'row', gap: space.md, padding: space.sm, borderRadius: 12,
            backgroundColor: n.read_at ? 'transparent' : c.surface, alignItems: 'center' }}>
            <Avatar path={n.actor?.avatar_path} name={n.actor?.display_name ?? n.actor?.username ?? 'A'} size={40} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: c.text }}>
                <Text style={{ fontWeight: '700' }}>{n.actor?.display_name ?? n.actor?.username ?? 'Always On'} </Text>
                {n.body ?? t(VERB[n.type] ?? 'tabs.notifications')}
              </Text>
              <Text style={{ color: c.textMuted, fontSize: 12 }}>{t(VERB[n.type] ?? 'tabs.notifications')} · {timeAgo(n.created_at, settings.language)}</Text>
            </View>
          </Pressable>
        )}
      />
    </>
  );
}
