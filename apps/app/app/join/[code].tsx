import { useEffect, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { useT } from '@/lib/i18n';
import { space } from '@/lib/theme';
import { Body, Button, Card, Center, ErrorText, Loading, Notice, Title } from '@/components/ui';

interface Preview { conversation_id: string; kind: string; title: string | null; description: string | null; member_count: number; requires_approval: boolean }

export default function Join() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const t = useT();
  const [p, setP] = useState<Preview | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [requested, setRequested] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { supabase.rpc('invite_preview', { p_code: code }).then(({ data }) => setP(((data ?? []) as Preview[])[0] ?? null)); }, [code]);
  if (p === undefined) return <Loading />;
  if (!p) return <Center><ErrorText>{t('chat.inviteInvalid')}</ErrorText><Button variant="secondary" title={t('common.back')} onPress={() => router.replace('/')} /></Center>;
  return (
    <Center>
      <Card style={{ gap: space.md, maxWidth: 420, width: '100%' }}>
        <Title>{p.title ?? 'Grup'}</Title>
        {p.description ? <Body>{p.description}</Body> : null}
        <Body muted>{p.kind === 'channel' ? 'Channel' : t('chat.groups')} · {t('chat.members', { n: p.member_count })} · 🔒 E2E</Body>
        {requested ? <Notice>{t('chat.requested')}</Notice> : (
          <Button title={p.requires_approval ? t('chat.join') : t('chat.join')} loading={busy} onPress={async () => {
            setBusy(true); setError(null);
            const { data, error: e } = await supabase.rpc('join_by_invite', { p_code: code });
            setBusy(false);
            if (e) setError(friendlyError(e));
            else if (data === 'requested') setRequested(true);
            else router.replace(`/chat/${p.conversation_id}`);
          }} />
        )}
        <ErrorText>{error}</ErrorText>
      </Card>
    </Center>
  );
}
