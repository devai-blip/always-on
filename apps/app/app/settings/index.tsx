import { useEffect, useState } from 'react';
import { router, Stack } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { supabase } from '@/lib/supabase';
import { useT } from '@/lib/i18n';
import { useColors } from '@/lib/theme';
import { LinkRow, Screen } from '@/components/ui';

export default function SettingsHome() {
  const t = useT();
  const c = useColors();
  const [admin, setAdmin] = useState(false);
  useEffect(() => { supabase.rpc('is_admin').then(({ data }) => setAdmin(!!data)); }, []);
  const ic = (n: keyof typeof Ionicons.glyphMap) => <Ionicons name={n} size={20} color={c.text} />;
  const rows: [string, string, keyof typeof Ionicons.glyphMap][] = [
    [t('profile.edit'), '/settings/profile', 'person-circle-outline'],
    [t('settings.account'), '/settings/account', 'shield-checkmark-outline'],
    [t('settings.devices'), '/devices', 'phone-portrait-outline'],
    [t('settings.privacy'), '/settings/privacy', 'lock-closed-outline'],
    [t('settings.notifications'), '/settings/notifications', 'notifications-outline'],
    [t('settings.content'), '/settings/content', 'eye-off-outline'],
    [t('settings.closeFriends'), '/settings/close-friends', 'star-outline'],
    [t('settings.blocked'), '/settings/blocked', 'ban-outline'],
    [t('settings.appearance'), '/settings/appearance', 'color-palette-outline'],
    [t('settings.wellbeing'), '/settings/wellbeing', 'hourglass-outline'],
    [t('settings.family'), '/settings/family', 'people-outline'],
    [t('settings.legal'), '/legal/terms', 'document-text-outline'],
  ];
  return (
    <Screen scroll>
      <Stack.Screen options={{ title: t('settings.title') }} />
      {rows.map(([label, href, icon]) => <LinkRow key={href} label={label} icon={ic(icon)} onPress={() => router.push(href as never)} />)}
      {admin ? <LinkRow label={t('settings.admin')} icon={ic('hammer-outline')} onPress={() => router.push('/settings/admin')} /> : null}
      <LinkRow danger label={t('settings.signOut')} icon={<Ionicons name="log-out-outline" size={20} color={c.danger} />}
        onPress={async () => { await supabase.auth.signOut({ scope: 'local' }); router.replace('/(auth)/login'); }} />
    </Screen>
  );
}
