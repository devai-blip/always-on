// POST /functions/v1/livekit-token  { call_id } | { live_id }
// Returns a short-lived LiveKit access token for the signed-in user.
// Secrets: LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET (supabase secrets set ...)
import { createClient } from 'npm:@supabase/supabase-js@2';
import { AccessToken } from 'npm:livekit-server-sdk@2';
import { AccessDenied, callGrant, liveGrant, parseRequest } from '../_shared/grants.ts';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json(405, { error: 'POST only' });

  const url = Deno.env.get('SUPABASE_URL')!;
  const authHeader = req.headers.get('Authorization') ?? '';
  // acts as the caller: RLS applies to every query below
  const asUser = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false },
  });
  const { data: auth } = await asUser.auth.getUser();
  const user = auth?.user;
  if (!user) return json(401, { error: 'not signed in' });

  try {
    const request = parseRequest(await req.json().catch(() => ({})));
    let grant;
    if (request.kind === 'call') {
      // RLS: the row is only visible to members of the conversation
      const { data: call } = await asUser.from('calls')
        .select('id, conversation_id, status, e2ee').eq('id', request.callId).maybeSingle();
      grant = callGrant(call, !!call);
    } else {
      // RLS: hidden if the host blocked the viewer or is private and not followed
      const { data: live } = await asUser.from('live_streams')
        .select('id, host_id, status').eq('id', request.liveId).maybeSingle();
      grant = liveGrant(live, user.id, !!live);
    }

    const { data: profile } = await asUser.from('profiles')
      .select('username, display_name, avatar_path').eq('id', user.id).maybeSingle();

    const at = new AccessToken(Deno.env.get('LIVEKIT_API_KEY')!, Deno.env.get('LIVEKIT_API_SECRET')!, {
      identity: user.id,
      name: profile?.display_name ?? profile?.username ?? 'Always On',
      metadata: JSON.stringify({ username: profile?.username, avatar: profile?.avatar_path }),
      ttl: grant.ttlSeconds,
    });
    at.addGrant({
      room: grant.room, roomJoin: true,
      canPublish: grant.canPublish, canSubscribe: grant.canSubscribe, canPublishData: grant.canPublishData,
      hidden: grant.hidden,
    });
    return json(200, { url: Deno.env.get('LIVEKIT_URL'), token: await at.toJwt(), room: grant.room, e2ee: grant.e2ee });
  } catch (err) {
    if (err instanceof AccessDenied) return json(403, { error: err.message });
    console.error(err);
    return json(500, { error: 'internal error' });
  }
});
