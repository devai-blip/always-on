import { useEffect, useState } from 'react';
import { FlatList, Pressable, Text } from 'react-native';
import { Stack, router, useLocalSearchParams } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import { cachedMessages, forwardMessage, sendPayload } from '@/lib/e2ee';
import { CONVERSATION_SELECT, conversationTitle } from '@/lib/conversations';
import { useT } from '@/lib/i18n';
import { radius, space, useColors } from '@/lib/theme';
import { ErrorText, Input } from '@/components/ui';
import type { Conversation } from '@/lib/types';

/** Pick a chat to forward a message to (from + msg) or to share a link/text (text). */
export default function PickChat() {
  const { from, msg, text } = useLocalSearchParams<{ from?: string; msg?: string; text?: string }>();
  const t = useT();
  const c = useColors();
  const { session } = useSession();
  const [convs, setConvs] = useState<Conversation[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    supabase.from('conversations').select(CONVERSATION_SELECT).order('last_message_at', { ascending: false, nullsFirst: false }).limit(200)
      .then(({ data }) => setConvs((data ?? []) as unknown as Conversation[]));
  }, []);
  const pick = async (to: string) => {
    setBusy(to); setError(null);
    try {
      if (from && msg) {
        const m = (await cachedMessages(from)).find((x) => x.id === msg);
        if (!m) throw new Error(t('common.error'));
        await forwardMessage(m, to);
      } else if (text) {
        await sendPayload(to, { t: 'text', text });
      }
      router.replace(`/chat/${to}`);
    } catch (e) { setError(friendlyError(e)); setBusy(null); }
  };
  const shown = convs.filter((cv) => conversationTitle(cv, session?.user.id).toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <Stack.Screen options={{ title: from ? t('chat.forwardTo') : t('post.sendToChat') }} />
      <FlatList data={shown} keyExtractor={(cv) => cv.id}
        contentContainerStyle={{ padding: space.lg, gap: space.sm, maxWidth: 720, width: '100%', alignSelf: 'center' }}
        ListHeaderComponent={<><Input value={q} onChangeText={setQ} placeholder={t('common.search')} /><ErrorText>{error}</ErrorText></>}
        renderItem={({ item }) => (
          <Pressable onPress={() => pick(item.id)} disabled={!!busy}
            style={{ padding: space.md, backgroundColor: c.surface, borderRadius: radius.lg, opacity: busy && busy !== item.id ? 0.5 : 1 }}>
            <Text style={{ color: c.text, fontWeight: '600' }}>{busy === item.id ? t('common.loading') : conversationTitle(item, session?.user.id)}</Text>
          </Pressable>
        )} />
    </>
  );
}
