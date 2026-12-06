import '@/lib/polyfills';
import { useEffect, type ReactNode } from 'react';
import { Stack, router, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { SessionProvider, useSession } from '@/lib/session';
import { SettingsProvider } from '@/lib/settings';
import { useColors, useThemeMode } from '@/lib/theme';
import { useT } from '@/lib/i18n';
import { setupForegroundNotifications } from '@/lib/push';
import { IncomingCall } from '@/components/IncomingCall';
import { WellbeingGuard } from '@/components/WellbeingGuard';

function WithSettings({ children }: { children: ReactNode }) {
  const { session } = useSession();
  return <SettingsProvider userId={session?.user.id ?? null}>{children}</SettingsProvider>;
}

/** Deep links need a signed-in, onboarded account; everything else goes through "/". */
function AuthGate() {
  const { loading, session, profile } = useSession();
  const segments = useSegments() as string[];
  useEffect(() => {
    if (loading) return;
    const top = segments[0] ?? '';
    const open = top === '' || top === '(auth)' || top === 'legal' || top === 'index';
    if (!session && !open) router.replace('/login');
    else if (session && profile && !profile.onboarded && top !== 'onboarding' && !open) router.replace('/onboarding');
  }, [loading, session, profile?.onboarded, segments.join('/')]);
  return null;
}

function Nav() {
  const c = useColors();
  const mode = useThemeMode();
  const t = useT();
  return (
    <>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerStyle: { backgroundColor: c.bg }, headerTintColor: c.text, contentStyle: { backgroundColor: c.bg },
        headerTitleStyle: { fontWeight: '700' } }}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)/login" options={{ headerShown: false }} />
        <Stack.Screen name="(auth)/reset" options={{ title: t('auth.newPassword') }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="onboarding" options={{ title: t('onb.title'), headerBackVisible: false }} />
        <Stack.Screen name="setup-device" options={{ title: t('device.title'), headerBackVisible: false }} />
        <Stack.Screen name="compose" options={{ title: t('compose.title'), presentation: 'modal' }} />
        <Stack.Screen name="upload" options={{ title: t('compose.video'), presentation: 'modal' }} />
        <Stack.Screen name="story/new" options={{ title: t('story.new'), presentation: 'modal' }} />
        <Stack.Screen name="story/[userId]" options={{ headerShown: false, presentation: 'fullScreenModal' }} />
        <Stack.Screen name="call/[id]" options={{ headerShown: false }} />
        <Stack.Screen name="chat/new" options={{ title: t('chat.new'), presentation: 'modal' }} />
        <Stack.Screen name="chat/pick" options={{ title: t('chat.forwardTo'), presentation: 'modal' }} />
        <Stack.Screen name="post/[id]" options={{ title: 'Post' }} />
        <Stack.Screen name="join/[code]" options={{ title: t('chat.invite') }} />
        <Stack.Screen name="+not-found" options={{ headerShown: false }} />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  useEffect(() => { setupForegroundNotifications(); }, []);
  return (
    <SafeAreaProvider>
      <SessionProvider>
        <WithSettings>
          <Nav />
          <AuthGate />
          <IncomingCall />
          <WellbeingGuard />
        </WithSettings>
      </SessionProvider>
    </SafeAreaProvider>
  );
}
