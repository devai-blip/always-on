// POST /functions/v1/livekit-webhook  (configure this URL in LiveKit: Settings > Webhooks)
// Keeps calls and live_streams in sync with what really happens in the rooms.
// Every update is idempotent: LiveKit may deliver an event more than once.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { WebhookReceiver } from 'npm:livekit-server-sdk@2';
import { parseRoom } from '../_shared/grants.ts';

const receiver = new WebhookReceiver(Deno.env.get('LIVEKIT_API_KEY')!, Deno.env.get('LIVEKIT_API_SECRET')!);
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false },
});

Deno.serve(async (req) => {
  let event;
  try {
    event = await receiver.receive(await req.text(), req.headers.get('Authorization') ?? undefined);
  } catch {
    return new Response('bad signature', { status: 401 });
  }
  const room = event.room?.name ? parseRoom(event.room.name) : null;
  if (!room) return new Response('ignored');
  const now = new Date().toISOString();
  const identity = event.participant?.identity;
  const count = event.room?.numParticipants ?? 0;

  if (room.kind === 'call') {
    switch (event.event) {
      case 'participant_joined':
        if (identity) {
          await admin.from('call_participants')
            .upsert({ call_id: room.id, user_id: identity, joined_at: now, left_at: null });
        }
        // a second person in the room means the call was answered
        if (count >= 2) {
          await admin.from('calls').update({ status: 'active', answered_at: now })
            .eq('id', room.id).eq('status', 'ringing');
        }
        break;
      case 'participant_left':
        if (identity) {
          await admin.from('call_participants').update({ left_at: now })
            .eq('call_id', room.id).eq('user_id', identity);
        }
        break;
      case 'room_finished':
        await admin.from('calls').update({ status: 'missed', ended_at: now }).eq('id', room.id).eq('status', 'ringing');
        await admin.from('calls').update({ status: 'ended', ended_at: now }).eq('id', room.id).eq('status', 'active');
        break;
    }
  } else {
    switch (event.event) {
      case 'track_published': {
        // the host's first published track takes the stream live
        const { data: live } = await admin.from('live_streams').select('host_id, status').eq('id', room.id).maybeSingle();
        if (live && live.host_id === identity && live.status === 'starting') {
          await admin.from('live_streams').update({ status: 'live', started_at: now }).eq('id', room.id);
        }
        break;
      }
      case 'participant_joined':
      case 'participant_left': {
        const viewers = Math.max(0, count - 1);
        const { data: live } = await admin.from('live_streams').select('peak_viewers').eq('id', room.id).maybeSingle();
        await admin.from('live_streams')
          .update({ viewer_count: viewers, peak_viewers: Math.max(viewers, live?.peak_viewers ?? 0) })
          .eq('id', room.id);
        break;
      }
      case 'room_finished':
        await admin.from('live_streams').update({ status: 'ended', ended_at: now, viewer_count: 0 })
          .eq('id', room.id).neq('status', 'ended');
        break;
    }
  }
  return new Response('ok');
});
