import { useCallback, useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { Stack } from 'expo-router';
import { supabase, friendlyError } from '@/lib/supabase';
import { useT } from '@/lib/i18n';
import { space, useColors } from '@/lib/theme';
import { Body, Button, ErrorText, Input, Screen } from '@/components/ui';

export default function CloseFriends() {
  const t = useT();
  const c = useColors();
  const [list, setList] = useState<{ id: string; username: string }[]>([]);
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const { data } = await supabase.from('close_friends').select('friend_id');
    const ids = (data ?? []).map((x) => x.friend_id);
    const { data: ps } = ids.length ? await supabase.from('profiles').select('id, username').in('id', ids) : { data: [] };
    setList((ps ?? []) as never);
  }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: t('settings.closeFriends') }} />
      <Body muted>{t('story.closeFriends')}</Body>
      <Input value={name} onChangeText={setName} placeholder="@username" autoCapitalize="none" onSubmitEditing={async () => {
        setError(null);
        const { data: p } = await supabase.from('profiles').select('id').eq('username', name.trim().replace(/^@/, '').toLowerCase()).maybeSingle();
        if (!p) { setError(t('search.noResults')); return; }
        const { error: e } = await supabase.from('close_friends').insert({ friend_id: p.id });
        if (e) setError(friendlyError(e)); else { setName(''); load(); }
      }} />
      <ErrorText>{error}</ErrorText>
      {list.map((p) => (
        <View key={p.id} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
          <Text style={{ color: c.text, flex: 1 }}>⭐ @{p.username}</Text>
          <Button small variant="ghost" title={t('chat.remove')} onPress={async () => { await supabase.from('close_friends').delete().eq('friend_id', p.id); load(); }} />
        </View>
      ))}
    </Screen>
  );
}
