// POST { email, password } -> creates a confirmed account (no confirmation email needed,
// so Supabase's free email limit of a few messages per hour never blocks sign-ups).
// Abuse guard: 5 sign-ups per IP per hour.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

async function sha256(s: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const { email, password } = await req.json().catch(() => ({}));
  if (typeof email !== 'string' || !/^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(email.trim())) return json(400, { error: 'EMAIL_INVALID' });
  if (typeof password !== 'string' || password.length < 8 || password.length > 72) return json(400, { error: 'PASSWORD_WEAK' });

  const ip = (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim() || 'unknown';
  const ipHash = await sha256(`${ip}|${Deno.env.get('SUPABASE_URL')}`);
  const since = new Date(Date.now() - 3600_000).toISOString();
  const { count } = await admin.from('signup_attempts').select('*', { count: 'exact', head: true }).eq('ip_hash', ipHash).gte('created_at', since);
  if ((count ?? 0) >= 5) return json(429, { error: 'RATE_LIMITED' });
  await admin.from('signup_attempts').insert({ ip_hash: ipHash });

  const { error } = await admin.auth.admin.createUser({ email: email.trim().toLowerCase(), password, email_confirm: true });
  if (error) {
    const exists = /already|registered|exists/i.test(error.message);
    return json(exists ? 409 : 400, { error: exists ? 'EMAIL_TAKEN' : 'SIGNUP_FAILED' });
  }
  return json(200, { ok: true });
});
