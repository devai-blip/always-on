// Android / iOS builds: Expo push service (free). Android needs a free Firebase project
// (google-services.json); iOS app builds need an Apple developer account, so on iPhone the
// free route is the PWA (Web Push) instead.
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import { supabase } from './supabase';

export function pushSupported() { return Platform.OS === 'android' || Platform.OS === 'ios'; }

export function setupForegroundNotifications() {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: true, shouldSetBadge: false }),
  });
  if (Platform.OS === 'android') {
    Notifications.setNotificationChannelAsync('calls', { name: 'Panggilan', importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 400, 200, 400, 200, 400], sound: 'default', lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC }).catch(() => {});
    Notifications.setNotificationChannelAsync('default', { name: 'Umum', importance: Notifications.AndroidImportance.DEFAULT }).catch(() => {});
  }
}

export async function pushEnabled() {
  return (await Notifications.getPermissionsAsync()).granted;
}

export async function enablePush() {
  const perm = await Notifications.requestPermissionsAsync();
  if (!perm.granted) throw new Error('Izin notifikasi ditolak.');
  const projectId = (Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined)?.eas?.projectId;
  if (!projectId) throw new Error('Push belum dikonfigurasi di build ini (EAS projectId kosong).');
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  const { data: u } = await supabase.auth.getUser();
  const { error } = await supabase.from('push_subscriptions').upsert({ user_id: u.user?.id, kind: 'expo', endpoint: token,
    user_agent: `${Platform.OS} ${Platform.Version}` }, { onConflict: 'endpoint' });
  if (error) throw error;
}

export async function disablePush() {
  const { data: u } = await supabase.auth.getUser();
  await supabase.from('push_subscriptions').delete().eq('user_id', u.user?.id ?? '').eq('kind', 'expo');
}

export async function registerServiceWorker() { return null; }
