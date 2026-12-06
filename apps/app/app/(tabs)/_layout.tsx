import { useEffect, useState } from 'react';
import { Redirect, Tabs } from 'expo-router';
import { useWindowDimensions } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useSession } from '@/lib/session';
import { family, space, useColors } from '@/lib/theme';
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
  const icon = (name: Icon) => ({ color, size, focused }: { color: unknown; size: number; focused: boolean }) => (
    <Ionicons name={(focused ? name : `${name}-outline`) as Icon} color={color as string} size={size} />
  );
  return (
    <Tabs screenOptions={{
      headerStyle: { backgroundColor: c.bg, borderBottomColor: c.border } as never, headerShadowVisible: false, headerTintColor: c.text,
      headerTitleStyle: { fontWeight: '800', fontFamily: family },
      tabBarStyle: wide
        ? { backgroundColor: c.surface, borderRightColor: c.border, width: 250, paddingTop: space.lg }
        : { backgroundColor: c.glass, borderTopColor: c.border, height: 64, paddingTop: 6 },
      tabBarActiveTintColor: c.accentText, tabBarInactiveTintColor: c.textMuted, sceneStyle: { backgroundColor: c.bg },
      tabBarActiveBackgroundColor: wide ? 'rgba(255,176,32,0.12)' : undefined,
      tabBarItemStyle: wide ? { borderRadius: 14, marginHorizontal: 10, marginVertical: 2 } : undefined,
      tabBarLabelStyle: { fontWeight: '700', fontFamily: family, fontSize: wide ? 15 : 11 },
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
