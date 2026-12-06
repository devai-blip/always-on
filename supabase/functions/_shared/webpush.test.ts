// Run: npx tsx --test supabase/functions/_shared/webpush.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, createPublicKey, verify as nodeVerify, randomBytes } from 'node:crypto';
// @ts-expect-error no types for http_ece
import ece from 'http_ece';
import { b64urlDecode, b64urlEncode, encryptPayload, vapidAuthorization } from './webpush.ts';
import { pushText } from './notify-text.ts';

test('RFC 8291 payload decrypts with an independent implementation (http_ece)', async () => {
  const ua = createECDH('prime256v1');
  ua.generateKeys();
  const auth = randomBytes(16);
  const sub = { endpoint: 'https://fcm.googleapis.com/fcm/send/abc', p256dh: b64urlEncode(ua.getPublicKey()), auth: b64urlEncode(auth) };
  const message = JSON.stringify({ title: 'Budi', body: 'Panggilan video masuk 📞', url: '/call/123' });
  const body = await encryptPayload(sub, new TextEncoder().encode(message));
  const plain = ece.decrypt(Buffer.from(body), { version: 'aes128gcm', privateKey: ua, authSecret: auth });
  assert.equal(plain.toString('utf8'), message);
});

test('VAPID JWT is a valid ES256 signature for the push service origin', async () => {
  const kp = createECDH('prime256v1');
  kp.generateKeys();
  const vapid = { publicKey: b64urlEncode(kp.getPublicKey()), privateKey: b64urlEncode(kp.getPrivateKey()), subject: 'mailto:tim@alwayson.app' };
  const header = await vapidAuthorization('https://updates.push.services.mozilla.com/wpush/v2/xyz', vapid, 1_800_000_000);
  const m = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header)!;
  assert.ok(m);
  const claims = JSON.parse(Buffer.from(b64urlDecode(m[2])).toString());
  assert.equal(claims.aud, 'https://updates.push.services.mozilla.com');
  assert.equal(claims.exp, 1_800_000_000 + 43200);
  const pub = kp.getPublicKey();
  const key = createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64urlEncode(pub.subarray(1, 33)), y: b64urlEncode(pub.subarray(33)) }, format: 'jwk' });
  assert.ok(nodeVerify('sha256', Buffer.from(`${m[1]}.${m[2]}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(b64urlDecode(m[3]))));
  assert.equal(m[4], vapid.publicKey);
});

test('push text never leaks message content and links to the right screen', () => {
  const base = { body: null, post_id: null, conversation_id: null, call_id: null, live_id: null };
  assert.deepEqual(pushText({ ...base, type: 'message', conversation_id: 'c1' }, 'Budi', 'id'),
    { title: 'Budi', body: 'Pesan baru (terenkripsi)', url: '/chat/c1', urgent: false });
  assert.equal(pushText({ ...base, type: 'call', call_id: 'k9', body: 'Panggilan video masuk' }, 'Budi', 'id').urgent, true);
  assert.equal(pushText({ ...base, type: 'like', post_id: 'p1' }, 'Ann', 'en').body, 'liked your post');
});
