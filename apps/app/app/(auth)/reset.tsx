import { useState } from 'react';
import { router } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { useT } from '@/lib/i18n';
import { Button, ErrorText, Input, Screen } from '@/components/ui';

/** Landing page of the password-reset email link (the session comes from the URL). */
export default function Reset() {
  const t = useT();
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Screen scroll>
      <Input label={t('auth.newPassword')} value={pw} onChangeText={setPw} secureTextEntry autoComplete="new-password" placeholder={t('auth.passwordHint')} />
      <Button title={t('auth.setPassword')} disabled={pw.length < 8} loading={busy} onPress={async () => {
        setBusy(true); setError(null);
        const { error: e } = await supabase.auth.updateUser({ password: pw });
        setBusy(false);
        if (e) setError(friendlyError(e)); else router.replace('/');
      }} />
      <ErrorText>{error}</ErrorText>
    </Screen>
  );
}
