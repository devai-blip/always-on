import { useEffect, useState } from 'react';
import { Redirect, Tabs } from 'expo-router';
import { useWindowDimensions } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSession } from '@/lib/session';
import { useColors } from '@/lib/theme';
import { useT } from '@/lib/i18n';
import { supabase } from '@/lib/supabase';
import { onIncoming } from '@/lib/e2ee';

type Icon = keyof typeof Ionicons.glyphMap;

export default function TabsLayout() {
  const { session, profile, e2ee, loading } = useSession();
  const c = useColors();
  const t = useT();
  const { width } = useWindowDimensions();
  const [unread, setUnread] = useState(0);
  useEffect(() => {
    if (!session) return;
    const load = () => supabase.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null)
      .then(({ count }) => setUnread(count ?? 0));
    load();
    const ch = supabase.channel('notif-badge').on('postgres_changes', { event: '*', schema: 'public', table: 'notifications' }, load).subscribe();
    const off = onIncoming(load);
    return () => { supabase.removeChannel(ch); off(); };
  }, [session?.user.id]);
  if (!loading && !session) return <Redirect href="/login" />;
  if (profile && !profile.onboarded) return <Redirect href="/onboarding" />;
  if (e2ee !== 'loading' && e2ee !== 'ready') return <Redirect href="/setup-device" />;
  const wide = width >= 900;
  const icon = (name: Icon) => ({ color, size }: { color: unknown; size: number }) => <Ionicons name={name} color={color as string} size={size} />;
  return (
    <Tabs screenOptions={{
      headerStyle: { backgroundColor: c.bg }, headerTintColor: c.text, headerTitleStyle: { fontWeight: '700' },
      tabBarStyle: { backgroundColor: c.surface, borderTopColor: c.border, borderRightColor: c.border },
      tabBarActiveTintColor: c.accentText, tabBarInactiveTintColor: c.textMuted, sceneStyle: { backgroundColor: c.bg },
      tabBarPosition: wide ? 'left' : 'bottom', tabBarVariant: wide ? 'material' : 'uikit', tabBarLabelPosition: wide ? 'beside-icon' : 'below-icon',
    }}>
      <Tabs.Screen name="index" options={{ title: t('tabs.home'), tabBarLabel: t('tabs.home'), tabBarIcon: icon('home'), tabBarBadge: unread ? Math.min(unread, 99) : undefined,
        tabBarBadgeStyle: { backgroundColor: c.live } }} />
      <Tabs.Screen name="shorts" options={{ title: t('tabs.shorts'), tabBarLabel: t('tabs.shorts'), tabBarIcon: icon('play-circle'), headerShown: false }} />
      <Tabs.Screen name="watch" options={{ title: t('tabs.watch'), tabBarLabel: t('tabs.watch'), tabBarIcon: icon('tv') }} />
      <Tabs.Screen name="chats" options={{ title: t('tabs.chats'), tabBarLabel: t('tabs.chats'), tabBarIcon: icon('chatbubbles') }} />
      <Tabs.Screen name="profile" options={{ title: t('tabs.profile'), tabBarLabel: t('tabs.profile'), tabBarIcon: icon('person-circle') }} />
    </Tabs>
  );
}
