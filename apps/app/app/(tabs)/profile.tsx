import { useEffect } from 'react';
import { router, useNavigation } from 'expo-router';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSession } from '@/lib/session';
import { useColors } from '@/lib/theme';
import { useT } from '@/lib/i18n';
import { ProfileView } from '@/components/ProfileView';
import { IconButton } from '@/components/ui';

export default function MyProfile() {
  const { session, profile } = useSession();
  const nav = useNavigation();
  const c = useColors();
  const t = useT();
  useEffect(() => {
    nav.setOptions({ title: profile?.username ? `@${profile.username}` : t('tabs.profile'), headerRight: () => (
      <IconButton label={t('profile.settings')} onPress={() => router.push('/settings')} style={{ marginRight: 12 }}
        icon={<Ionicons name="settings-outline" size={22} color={c.text} />} />
    ) });
  }, [nav, profile?.username, c, t]);
  return <ProfileView userId={session?.user.id} />;
}
