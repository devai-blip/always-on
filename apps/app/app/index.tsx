import { Redirect } from 'expo-router';
import { useSession } from '@/lib/session';
import { configured } from '@/lib/config';
import { Body, Center, Loading, Screen, Title } from '@/components/ui';

export default function Index() {
  const { loading, session, profile, e2ee } = useSession();
  if (!configured) {
    return <Screen><Center><Title>Always On</Title><Body muted>EXPO_PUBLIC_SUPABASE_URL / EXPO_PUBLIC_SUPABASE_ANON_KEY belum diisi.</Body></Center></Screen>;
  }
  if (loading || (session && (!profile || e2ee === 'loading'))) return <Screen><Loading /></Screen>;
  if (!session) return <Redirect href="/login" />;
  if (!profile?.onboarded) return <Redirect href="/onboarding" />;
  if (e2ee !== 'ready') return <Redirect href="/setup-device" />;
  return <Redirect href="/(tabs)" />;
}
