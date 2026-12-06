import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { report } from '@/lib/social';
import { friendlyError } from '@/lib/supabase';
import { useT, type TKey } from '@/lib/i18n';
import { radius, space, useColors } from '@/lib/theme';
import { Button, ErrorText, Input, Notice, Title } from './ui';

const REASONS = ['spam', 'harassment', 'hate', 'violence', 'sexual', 'child_safety', 'self_harm', 'scam', 'impersonation', 'ip', 'other'] as const;
export interface ReportTarget { type: 'post' | 'comment' | 'user' | 'message' | 'live' | 'story' | 'conversation'; id: string; userId: string | null }

export function ReportSheet({ target, onClose }: { target: ReportTarget | null; onClose: () => void }) {
  const t = useT();
  const c = useColors();
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => { setReason(null); setDetails(''); setDone(false); setError(null); onClose(); };
  return (
    <Modal transparent visible={!!target} animationType="fade" onRequestClose={close}>
      <Pressable style={{ flex: 1, backgroundColor: c.overlay, justifyContent: 'flex-end' }} onPress={close}>
        <Pressable onPress={() => {}} style={{ backgroundColor: c.surface, borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg,
          padding: space.lg, gap: space.md, maxHeight: '85%', maxWidth: 560, width: '100%', alignSelf: 'center' }}>
          <Title style={{ fontSize: 20 }}>{t('report.title')}</Title>
          {done ? <Notice>{t('report.sent')}</Notice> : (
            <ScrollView contentContainerStyle={{ gap: space.sm }}>
              <Text style={{ color: c.textMuted }}>{t('report.why')}</Text>
              {REASONS.map((r) => (
                <Pressable key={r} onPress={() => setReason(r)} accessibilityRole="radio" accessibilityState={{ checked: reason === r }}
                  style={{ padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: reason === r ? c.accent : c.border }}>
                  <Text style={{ color: c.text }}>{t(`report.reason.${r}` as TKey)}</Text>
                </Pressable>
              ))}
              <Input label={t('report.details')} value={details} onChangeText={setDetails} multiline maxLength={2000} />
              <ErrorText>{error}</ErrorText>
            </ScrollView>
          )}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button title={t('common.close')} variant="secondary" onPress={close} style={{ flex: 1 }} />
            {!done ? <Button title={t('common.send')} disabled={!reason} loading={busy} style={{ flex: 1 }} onPress={async () => {
              if (!target || !reason) return;
              setBusy(true); setError(null);
              try { await report(target.type, target.id, target.userId, reason, details); setDone(true); }
              catch (e) { setError(friendlyError(e)); } finally { setBusy(false); }
            }} /> : null}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
