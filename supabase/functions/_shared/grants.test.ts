// Run: npx tsx --test supabase/functions/_shared/grants.test.ts (from the repo root)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { AccessToken, TokenVerifier, WebhookReceiver } from 'livekit-server-sdk';
import { AccessDenied, callGrant, liveGrant, parseRequest, parseRoom } from './grants.ts';

const id = '3f1c2b7a-9d2e-4c41-8f5e-2a6b9c0d1e2f';

test('request parsing', () => {
  assert.deepEqual(parseRequest({ call_id: id }), { kind: 'call', callId: id });
  assert.deepEqual(parseRequest({ live_id: id }), { kind: 'live', liveId: id });
  assert.throws(() => parseRequest({ call_id: "x' or 1=1" }), AccessDenied);
});

test('call grants: members only, open calls only, e2ee flag passes through', () => {
  const call = { id, conversation_id: id, status: 'ringing', e2ee: true };
  const g = callGrant(call, true);
  assert.equal(g.room, `call_${id}`);
  assert.ok(g.canPublish && g.e2ee);
  assert.throws(() => callGrant(call, false), AccessDenied);
  assert.throws(() => callGrant({ ...call, status: 'ended' }, true), /ended/);
});

test('live grants: host publishes, viewers only watch, nobody joins before it starts', () => {
  const live = { id, host_id: 'host', status: 'starting' };
  assert.ok(liveGrant(live, 'host', true).canPublish);
  assert.throws(() => liveGrant(live, 'viewer', true), /not started/);
  const viewer = liveGrant({ ...live, status: 'live' }, 'viewer', true);
  assert.ok(!viewer.canPublish && viewer.canSubscribe && !viewer.canPublishData);
  assert.throws(() => liveGrant({ ...live, status: 'live' }, 'viewer', false), AccessDenied);
});

test('room names round-trip', () => {
  assert.deepEqual(parseRoom(`live_${id}`), { kind: 'live', id });
  assert.equal(parseRoom('random_room'), null);
});

test('livekit-server-sdk: token carries the grant; webhook signature is checked', async () => {
  const key = 'APIkey123', secret = 'secret-that-is-long-enough-for-hs256-0123456789';
  const g = liveGrant({ id, host_id: 'u1', status: 'live' }, 'u2', true);
  const at = new AccessToken(key, secret, { identity: 'u2', name: 'Budi', ttl: g.ttlSeconds });
  at.addGrant({ room: g.room, roomJoin: true, canPublish: g.canPublish, canSubscribe: g.canSubscribe,
    canPublishData: g.canPublishData, hidden: g.hidden });
  const claims = await new TokenVerifier(key, secret).verify(await at.toJwt());
  assert.equal(claims.video?.room, `live_${id}`);
  assert.equal(claims.video?.canPublish, false);

  const body = JSON.stringify({ event: 'room_finished', room: { name: `call_${id}`, numParticipants: 0 } });
  const signer = new AccessToken(key, secret);
  signer.sha256 = createHash('sha256').update(body).digest('base64');
  const receiver = new WebhookReceiver(key, secret);
  const ev = await receiver.receive(body, await signer.toJwt());
  assert.equal(ev.event, 'room_finished');
  assert.equal(parseRoom(ev.room!.name)?.kind, 'call');
  await assert.rejects(receiver.receive(body.replace('room_finished', 'room_started'), await signer.toJwt()));
});
