// Called by the database (pg_net) for every new notification. Free delivery:
//  - Web Push (VAPID) for browsers and installed PWAs, including iPhone (iOS 16.4+, added to Home Screen)
//  - Expo push service for Android/iOS app builds
// Settings: Vault secrets push_secret, vapid_public_key, vapid_private_key, vapid_subject (read via
// public.push_config(), service role only). Env vars with the same names in upper case override them.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { sendWebPush } from '../_shared/webpush.ts';
import { pushText } from '../_shared/notify-text.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });
type Config = { secret: string; vapid: { publicKey: string; privateKey: string; subject: string } };
let cached: Config | null = null;
async function config(): Promise<Config> {
  if (cached) return cached;
  const { data } = await admin.rpc('push_config');
  const v = (data ?? {}) as Record<string, string>;
  const pick = (name: string) => Deno.env.get(name.toUpperCase()) ?? v[name] ?? '';
  cached = {
    secret: pick('push_secret'),
    vapid: { publicKey: pick('vapid_public_key'), privateKey: pick('vapid_private_key'), subject: pick('vapid_subject') || 'mailto:admin@example.com' },
  };
  return cached;
}

Deno.serve(async (req) => {
  const { secret, vapid } = await config();
  if (!secret || req.headers.get('x-push-secret') !== secret) return new Response('forbidden', { status: 403 });
  const { notification_id } = await req.json().catch(() => ({}));
  const { data: n } = await admin.from('notifications').select('*').eq('id', notification_id).maybeSingle();
  if (!n) return new Response('gone');
  const [{ data: actor }, { data: settings }, { data: subs }] = await Promise.all([
    n.actor_id ? admin.from('profiles').select('display_name, username').eq('id', n.actor_id).maybeSingle() : Promise.resolve({ data: null }),
    admin.from('profile_settings').select('language').eq('user_id', n.user_id).maybeSingle(),
    admin.from('push_subscriptions').select('*').eq('user_id', n.user_id),
  ]);
  const text = pushText(n, actor?.display_name ?? actor?.username ?? 'Always On', settings?.language === 'en' ? 'en' : 'id');
  const payload = { ...text, tag: n.call_id ? `call-${n.call_id}` : n.conversation_id ? `chat-${n.conversation_id}` : n.type, notificationId: n.id };

  const gone: string[] = [];
  const expo: { to: string; title: string; body: string; data: unknown; sound: string; priority: string; channelId: string }[] = [];
  await Promise.all((subs ?? []).map(async (s) => {
    if (s.kind === 'webpush' && vapid.privateKey) {
      const status = await sendWebPush({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth }, payload, vapid,
        { urgency: text.urgent ? 'high' : 'normal', ttl: text.urgent ? 60 : 86400, topic: payload.tag.slice(0, 32).replace(/[^A-Za-z0-9_-]/g, '') })
        .catch(() => 0);
      if (status === 404 || status === 410) gone.push(s.id);
    } else if (s.kind === 'expo') {
      expo.push({ to: s.endpoint, title: text.title, body: text.body, data: { url: text.url }, sound: 'default',
        priority: 'high', channelId: text.urgent ? 'calls' : 'default' });
    }
  }));
  if (expo.length) {
    const res = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(expo),
    }).catch(() => null);
    const out = res ? await res.json().catch(() => null) : null;
    (out?.data ?? []).forEach((r: { status?: string; details?: { error?: string } }, i: number) => {
      if (r.details?.error === 'DeviceNotRegistered') {
        const sub = (subs ?? []).find((s) => s.endpoint === expo[i].to);
        if (sub) gone.push(sub.id);
      }
    });
  }
  if (gone.length) await admin.from('push_subscriptions').delete().in('id', gone);
  return new Response(JSON.stringify({ sent: (subs ?? []).length - gone.length }), { headers: { 'Content-Type': 'application/json' } });
});
