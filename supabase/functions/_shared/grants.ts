// Pure decision logic for LiveKit room access, shared by the edge functions and tests.

export type RoomRequest =
  | { kind: 'call'; callId: string }
  | { kind: 'live'; liveId: string };

export interface CallRow { id: string; conversation_id: string; status: string; e2ee: boolean }
export interface LiveRow { id: string; host_id: string; status: string }

export interface Grant {
  room: string;
  canPublish: boolean;
  canSubscribe: boolean;
  canPublishData: boolean;
  hidden: boolean;
  ttlSeconds: number;
  e2ee: boolean;
}

export class AccessDenied extends Error {}

export function parseRequest(body: unknown): RoomRequest {
  const b = (body ?? {}) as Record<string, unknown>;
  const uuid = /^[0-9a-f-]{36}$/i;
  if (typeof b.call_id === 'string' && uuid.test(b.call_id)) return { kind: 'call', callId: b.call_id };
  if (typeof b.live_id === 'string' && uuid.test(b.live_id)) return { kind: 'live', liveId: b.live_id };
  throw new AccessDenied('send call_id or live_id');
}

export function callGrant(call: CallRow | null, isMember: boolean): Grant {
  if (!call || !isMember) throw new AccessDenied('not a member of this call');
  if (call.status !== 'ringing' && call.status !== 'active') throw new AccessDenied('call has ended');
  return {
    room: `call_${call.id}`, canPublish: true, canSubscribe: true, canPublishData: true,
    hidden: false, ttlSeconds: 4 * 3600, e2ee: call.e2ee,
  };
}

export function liveGrant(live: LiveRow | null, userId: string, canSee: boolean): Grant {
  if (!live || !canSee) throw new AccessDenied('live not found');
  if (live.status === 'ended') throw new AccessDenied('live has ended');
  const isHost = live.host_id === userId;
  if (!isHost && live.status !== 'live') throw new AccessDenied('live has not started');
  return {
    room: `live_${live.id}`,
    canPublish: isHost,
    canSubscribe: true,
    canPublishData: isHost,
    hidden: false, // visible viewers keep LiveKit's participant count (viewer_count) accurate
    ttlSeconds: isHost ? 8 * 3600 : 4 * 3600,
    e2ee: false,
  };
}

/** Webhook room name -> what it belongs to. */
export function parseRoom(name: string): { kind: 'call' | 'live'; id: string } | null {
  const m = /^(call|live)_([0-9a-f-]{36})$/i.exec(name);
  return m ? { kind: m[1] as 'call' | 'live', id: m[2] } : null;
}
