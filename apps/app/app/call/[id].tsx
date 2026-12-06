import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { getRoomAccess, type RoomAccess } from '@/lib/livekit';
import { callKeys } from '@/lib/callKeys';
import { useT } from '@/lib/i18n';
import { useSession } from '@/lib/session';
import { P2PRoom } from '@/components/P2PRoom';
import { CallView } from '@/components/CallView';
import { Body, Button, Center, ErrorText, Loading, Screen } from '@/components/ui';
import type { Call } from '@/lib/types';

export default function CallScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const t = useT();
  const { session } = useSession();
  const [call, setCall] = useState<(Call & { transport: 'p2p' | 'livekit' }) | null>(null);
  const [members, setMembers] = useState<Set<string>>(new Set());
  const [access, setAccess] = useState<RoomAccess | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    (async () => {
      const { data } = await supabase.from('calls').select('*').eq('id', id).maybeSingle();
      if (!data) { setError(t('common.error')); return; }
      // the person called answers by opening the call; the caller keeps it ringing
      if (data.status === 'ringing' && data.started_by !== session?.user.id) await supabase.rpc('answer_call', { p_call: id }).then(() => {}, () => {});
      const { data: m } = await supabase.from('conversation_members').select('user_id').eq('conversation_id', data.conversation_id);
      setMembers(new Set((m ?? []).map((x) => x.user_id)));
      setCall(data as never);
      if (data.transport === 'livekit') getRoomAccess({ call_id: id }).then(setAccess).catch((e) => setError(friendlyError(e)));
    })();
  }, [id]);

  const leave = async () => {
    if (id) { await supabase.rpc('end_call', { p_call: id }); callKeys.forget(id); }
    if (router.canGoBack()) router.back(); else router.replace('/(tabs)/chats');
  };
  if (error) return <Screen><Center><ErrorText>{error}</ErrorText><Button title={t('common.close')} variant="secondary" onPress={leave} /></Center></Screen>;
  if (!call) return <Screen><Loading /></Screen>;
  if (call.status === 'ended' || call.status === 'missed' || call.status === 'declined') {
    return <Screen><Center><Body muted>{t('common.done')}</Body><Button title={t('common.close')} variant="secondary" onPress={leave} /></Center></Screen>;
  }
  if (call.transport === 'livekit') {
    const key = callKeys.get(call.id) ?? null;
    if (!access) return <Screen><Loading /></Screen>;
    return <Screen padded={false}><CallView serverUrl={access.url} token={access.token} e2eeKey={key} mode="call" video={call.kind === 'video'} onLeave={leave} /></Screen>;
  }
  return (
    <Screen padded={false} edges={['top', 'bottom', 'left', 'right']}>
      <P2PRoom topic={`call:${call.id}`} mode="mesh" video={call.kind === 'video'} allowUser={(u) => members.has(u)} onLeave={leave} />
    </Screen>
  );
}
