import { supabase } from './supabase';
import { BASE_PATH, VAPID_PUBLIC_KEY } from './config';

const b64ToBytes = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(s.length / 4) * 4, '='));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
};

export function pushSupported() {
  return typeof window !== 'undefined' && location.protocol !== 'file:' && 'serviceWorker' in navigator && 'PushManager' in window
    && 'Notification' in window && !!VAPID_PUBLIC_KEY;
}

export async function registerServiceWorker() {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  return navigator.serviceWorker.register(`${BASE_PATH}/sw.js`, { scope: `${BASE_PATH}/` }).catch(() => null);
}

export async function pushEnabled(): Promise<boolean> {
  if (!pushSupported()) return false;
  const reg = await navigator.serviceWorker.getRegistration();
  return !!(await reg?.pushManager.getSubscription());
}

/** Web Push (free, VAPID): browsers on Android/desktop, and iPhone when added to the Home Screen. */
export async function enablePush(): Promise<void> {
  if (!pushSupported()) throw new Error('unsupported');
  const reg = await registerServiceWorker();
  // the single-file .html has no sw.js beside it: push needs the hosted web build
  if (!reg) throw new Error('Notifikasi butuh versi web yang di-hosting (folder web lengkap), bukan file .html tunggal.');
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Izin notifikasi ditolak.');
  const sub = (await reg.pushManager.getSubscription())
    ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC_KEY) }));
  const j = sub.toJSON() as { endpoint: string; keys: { p256dh: string; auth: string } };
  const { data: u } = await supabase.auth.getUser();
  const { error } = await supabase.from('push_subscriptions').upsert({
    user_id: u.user?.id, kind: 'webpush', endpoint: j.endpoint, p256dh: j.keys.p256dh, auth: j.keys.auth,
    user_agent: navigator.userAgent.slice(0, 200),
  }, { onConflict: 'endpoint' });
  if (error) throw error;
}

export async function disablePush() {
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) { await supabase.from('push_subscriptions').delete().eq('endpoint', sub.endpoint); await sub.unsubscribe(); }
}

export function setupForegroundNotifications() { registerServiceWorker(); }
