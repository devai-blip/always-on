import { useEffect, useState } from 'react';
import { Modal, Text, View } from 'react-native';
import { router } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { useSession } from '@/lib/session';
import { useT } from '@/lib/i18n';
import { radius, space, useColors } from '@/lib/theme';
import { Button, ErrorText } from './ui';
import type { Call } from '@/lib/types';

/** Rings while the app is open. When it is closed, the push notification rings instead. */
export function IncomingCall() {
  const { session, e2ee } = useSession();
  const t = useT();
  const c = useColors();
  const me = session?.user.id;
  const [call, setCall] = useState<Call | null>(null);
  const [caller, setCaller] = useState('');
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!me || e2ee !== 'ready') return;
    const channel = supabase.channel(`calls:${me}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'calls' }, async (p) => {
        const cl = p.new as Call;
        if (cl.started_by === me || cl.status !== 'ringing') return;
        const { data } = await supabase.from('profiles').select('display_name, username').eq('id', cl.started_by!).maybeSingle();
        setCaller(data?.display_name ?? data?.username ?? '…');
        setCall(cl);
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'calls' }, (p) => {
        const cl = p.new as Call;
        setCall((cur) => (cur && cur.id === cl.id && cl.status !== 'ringing' ? null : cur));
      })
      .subscribe();
    return () => { supabase.removeChannel(channel); };
  }, [me, e2ee]);
  if (!call) return null;
  const answer = async () => {
    const { error: e } = await supabase.rpc('answer_call', { p_call: call.id });
    if (e) { setError(friendlyError(e)); return; }
    const id = call.id; setCall(null); router.push(`/call/${id}`);
  };
  const decline = async () => { await supabase.rpc('end_call', { p_call: call.id, p_decline: true }); setCall(null); };
  return (
    <Modal transparent animationType="fade" visible onRequestClose={decline}>
      <View style={{ flex: 1, backgroundColor: c.overlay, justifyContent: 'center', padding: space.xl }}>
        <View style={{ backgroundColor: c.surface, borderRadius: radius.lg, padding: space.xl, gap: space.md, maxWidth: 420, width: '100%', alignSelf: 'center' }}>
          <Text style={{ color: c.textMuted }}>{call.kind === 'video' ? t('call.incomingVideo') : t('call.incomingVoice')}</Text>
          <Text style={{ color: c.text, fontSize: 24, fontWeight: '700' }}>{caller}</Text>
          <Text style={{ color: c.textMuted }}>🔒 {t('call.encrypted')}</Text>
          <View style={{ flexDirection: 'row', gap: space.md }}>
            <Button title={t('call.decline')} variant="danger" onPress={decline} style={{ flex: 1 }} />
            <Button title={t('call.answer')} onPress={answer} style={{ flex: 1 }} />
          </View>
          <ErrorText>{error}</ErrorText>
        </View>
      </View>
    </Modal>
  );
}
