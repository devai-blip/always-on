import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import sodiumLib from 'libsodium-wrappers-sumo';
import {
  createE2EE, memoryTrustStore, E2EEError,
  type E2EE, type DeviceKeys, type DeviceRecord, type MasterKey, type Payload, type Prekey, type RecipientDevice,
  type ReceiverKeyState,
} from '../src/index';

let e: E2EE;
before(async () => {
  await sodiumLib.ready;
  e = createE2EE(sodiumLib as never);
});

interface Dev { keys: DeviceKeys; prekey: Prekey; published: { id: string; pk: string; sig: string } }
interface User { id: string; master: MasterKey; devices: Dev[]; version: number }

function makeDevice(userId: string): Dev {
  const keys = e.generateDeviceKeys(userId, randomUUID());
  const { prekey, published } = e.generatePrekey(keys, randomUUID());
  return { keys, prekey, published };
}
function makeUser(n: number): User {
  const id = randomUUID();
  return { id, master: e.generateMasterKey(), devices: Array.from({ length: n }, () => makeDevice(id)), version: 1 };
}
function record(u: User, d: Dev, master = u.master): RecipientDevice {
  const k = d.keys;
  return {
    userId: u.id, deviceId: k.deviceId, boxPk: k.boxPk, signPk: k.signPk, identityVersion: u.version,
    masterSignPk: master.publicKey, prekey: d.published,
    cert: e.certifyDevice(master, { userId: u.id, deviceId: k.deviceId, boxPk: k.boxPk, signPk: k.signPk, identityVersion: u.version }),
  };
}
const all = (...users: User[]) => users.flatMap((u) => u.devices.map((d) => record(u, d)));
const secrets = (...devs: Prekey[]) => (id: string) => devs.find((p) => p.id === id)?.sk;

function sendDirect(from: User, to: User[], payload: Payload, trust = memoryTrustStore()) {
  const conversationId = randomUUID(), messageId = randomUUID();
  const res = e.encryptPairwise({ conversationId, messageId, sender: from.devices[0].keys, recipients: all(from, ...to), payload, trust });
  return { conversationId, messageId, res };
}

function open(from: User, sent: ReturnType<typeof sendDirect>, to: User, dev: Dev, over: Partial<Parameters<E2EE['decryptPairwise']>[0]> = {}) {
  const k = sent.res.keys.find((x) => x.deviceId === dev.keys.deviceId)!;
  return e.decryptPairwise({
    conversationId: sent.conversationId, messageId: sent.messageId, senderUserId: from.id,
    senderDevice: record(from, from.devices[0]), ciphertext: sent.res.ciphertext, ephPk: sent.res.ephPk,
    signature: sent.res.signature, wrapped: k.wrapped, prekeyId: k.prekeyId, me: dev.keys,
    prekeySecret: secrets(dev.prekey), trust: memoryTrustStore(), ...over,
  });
}

test('direct message reaches every device of both users, wrapped to each device\'s prekey', () => {
  const alice = makeUser(2), budi = makeUser(3);
  const payload: Payload = { t: 'text', text: 'Halo Budi 👋 ünïcödé', replyTo: randomUUID() };
  const sent = sendDirect(alice, [budi], payload);
  assert.equal(sent.res.keys.length, 5);
  assert.ok(sent.res.keys.every((k) => k.prekeyId));
  for (const d of [...alice.devices, ...budi.devices]) {
    const owner = alice.devices.includes(d) ? alice : budi;
    assert.deepEqual(open(alice, sent, owner, d), payload);
  }
});

test('forward secrecy: once the prekey secret is erased, stolen identity keys cannot open the message', () => {
  const alice = makeUser(1), budi = makeUser(1);
  const sent = sendDirect(alice, [budi], { t: 'text', text: 'rahasia lama' });
  // the thief copies Budi's long-term keys after the weekly prekey rotation erased the old prekey
  assert.throws(() => open(alice, sent, budi, budi.devices[0], { prekeySecret: () => undefined }),
    (err: unknown) => err instanceof E2EEError && err.code === 'NO_PREKEY');
  // and the long-term box key alone does not open the wrap either
  const k = sent.res.keys[0];
  assert.throws(() => open(alice, sent, budi, budi.devices[0], { prekeyId: null, wrapped: k.wrapped }), /cannot open/);
});

test('envelope is signed by the sender device and bound to conversation and message', () => {
  const alice = makeUser(1), budi = makeUser(1), mallory = makeUser(1);
  const sent = sendDirect(alice, [budi], { t: 'text', text: 'asli' });
  assert.throws(() => open(alice, sent, budi, budi.devices[0], { messageId: randomUUID() }), /BAD_SIGNATURE/);
  assert.throws(() => open(alice, sent, budi, budi.devices[0], { conversationId: randomUUID() }), /BAD_SIGNATURE/);
  const raw = e.unb64(sent.res.ciphertext); raw[raw.length - 1] ^= 1;
  assert.throws(() => open(alice, sent, budi, budi.devices[0], { ciphertext: e.b64(raw) }), /BAD_SIGNATURE/);
  // a valid device of another user cannot pass as Alice's device
  assert.throws(() => open(alice, sent, budi, budi.devices[0], { senderDevice: record(mallory, mallory.devices[0]) }),
    (err: unknown) => err instanceof E2EEError && err.code === 'WRAPPER_NOT_ALLOWED');
  assert.throws(() => open(alice, sent, budi, budi.devices[0], { senderUserId: mallory.id, senderDevice: record(mallory, mallory.devices[0]) }),
    /BAD_SIGNATURE/);
});

test('forged devices, forged prekeys and changed identities are skipped', () => {
  const alice = makeUser(1), budi = makeUser(1), mallory = makeUser(1);
  const forgedDevice: RecipientDevice = { ...record(mallory, mallory.devices[0]), userId: budi.id, masterSignPk: budi.master.publicKey };
  const forgedPrekey: RecipientDevice = { ...record(budi, budi.devices[0]), prekey: mallory.devices[0].published };
  const trust = memoryTrustStore();
  const res = e.encryptPairwise({ conversationId: randomUUID(), messageId: randomUUID(), sender: alice.devices[0].keys,
    recipients: [forgedDevice, forgedPrekey], payload: { t: 'text', text: 'x' }, trust });
  assert.deepEqual(res.skipped.map((s) => s.reason).sort(), ['bad-prekey', 'bad-signature']);
  assert.equal(res.keys.length, 0);

  const swapped = record({ ...budi, version: 2 }, budi.devices[0], e.generateMasterKey());
  const res2 = e.encryptPairwise({ conversationId: randomUUID(), messageId: randomUUID(), sender: alice.devices[0].keys,
    recipients: [swapped], payload: { t: 'text', text: 'y' }, trust });
  assert.equal(res2.skipped[0].reason, 'changed');
});

test('groups: one ciphertext for any group size, hash ratchet, out-of-order, forward secrecy', () => {
  const alice = makeUser(1), budi = makeUser(1);
  const conv = randomUUID();
  let mine = e.createSenderKey(randomUUID(), 0);
  // Alice hands her sender key to Budi over the pairwise channel
  const dist = e.senderKeyDistribution(conv, mine) as Extract<Payload, { t: 'skdm' }>;
  const handed = sendDirect(alice, [budi], dist);
  const got = open(alice, handed, budi, budi.devices[0]) as Extract<Payload, { t: 'skdm' }>;
  let theirs: ReceiverKeyState = e.receiverFromDistribution(alice.devices[0].keys.deviceId, got);

  const sentMsgs: { messageId: string; env: ReturnType<E2EE['groupEncrypt']>['envelope'] }[] = [];
  for (let i = 0; i < 4; i++) {
    const messageId = randomUUID();
    const r = e.groupEncrypt({ conversationId: conv, messageId, sender: alice.devices[0].keys, state: mine, payload: { t: 'text', text: `pesan ${i}` } });
    mine = r.next;
    sentMsgs.push({ messageId, env: r.envelope });
  }
  const dec = (i: number, st: ReceiverKeyState) => e.groupDecrypt({ conversationId: conv, messageId: sentMsgs[i].messageId,
    senderUserId: alice.id, senderDevice: record(alice, alice.devices[0]), envelope: sentMsgs[i].env, state: st, trust: memoryTrustStore() });

  // receive 2, then 0, then 3, then 1
  let r = dec(2, theirs); theirs = r.next; assert.deepEqual(r.payload, { t: 'text', text: 'pesan 2' });
  r = dec(0, theirs); theirs = r.next; assert.deepEqual(r.payload, { t: 'text', text: 'pesan 0' });
  r = dec(3, theirs); theirs = r.next;
  r = dec(1, theirs); theirs = r.next; assert.deepEqual(r.payload, { t: 'text', text: 'pesan 1' });
  // a used message key is gone: replay fails
  assert.throws(() => dec(1, theirs), (err: unknown) => err instanceof E2EEError && err.code === 'OLD_MESSAGE');
  // a chain key leaked later cannot open earlier messages
  const leaked: ReceiverKeyState = { ...theirs, skipped: {} };
  assert.throws(() => dec(0, leaked), (err: unknown) => err instanceof E2EEError && err.code === 'OLD_MESSAGE');
  // members cannot forge a message as Alice even though they know the chain key
  const forged = e.groupEncrypt({ conversationId: conv, messageId: randomUUID(), sender: budi.devices[0].keys,
    state: { ...mine }, payload: { t: 'text', text: 'palsu' } });
  assert.throws(() => e.groupDecrypt({ conversationId: conv, messageId: randomUUID(), senderUserId: alice.id,
    senderDevice: record(alice, alice.devices[0]), envelope: forged.envelope, state: theirs, trust: memoryTrustStore() }), /BAD_SIGNATURE/);
});

test('groups: a message from far in the future is refused instead of burning CPU', () => {
  const alice = makeUser(1);
  const conv = randomUUID();
  const st = e.createSenderKey(randomUUID(), 0);
  const recv = e.receiverFromDistribution(alice.devices[0].keys.deviceId, e.senderKeyDistribution(conv, st) as never);
  const far = e.groupEncrypt({ conversationId: conv, messageId: 'm', sender: alice.devices[0].keys, state: { ...st, iteration: 5000 }, payload: { t: 'text', text: 'x' } });
  assert.throws(() => e.groupDecrypt({ conversationId: conv, messageId: 'm', senderUserId: alice.id, senderDevice: record(alice, alice.devices[0]),
    envelope: far.envelope, state: recv, trust: memoryTrustStore() }), /TOO_FAR_AHEAD/);
});

test('QR linking: master key + certificate + encrypted history bundle', () => {
  const budi = makeUser(1);
  const laptop = makeDevice(budi.id);
  const requestId = randomUUID();
  const link = e.createLinkRequest(laptop.keys, requestId);
  const row = { id: requestId, ephPk: link.ephPk, deviceId: laptop.keys.deviceId, boxPk: laptop.keys.boxPk, signPk: laptop.keys.signPk };
  assert.throws(() => e.approveLink({ qrText: link.qrText, request: { ...row, boxPk: makeDevice(budi.id).keys.boxPk },
    master: budi.master, userId: budi.id, identityVersion: 1 }), /do not match/);
  const ok = e.approveLink({ qrText: link.qrText, request: row, master: budi.master, userId: budi.id, identityVersion: 1 });
  const master = e.completeLink({ sealedMaster: ok.sealedMaster, ephPk: link.ephPk, ephSk: link.ephSk, expectedMasterPk: budi.master.publicKey });
  assert.equal(master.publicKey, budi.master.publicKey);
  const rec: DeviceRecord = { userId: budi.id, deviceId: laptop.keys.deviceId, boxPk: laptop.keys.boxPk, signPk: laptop.keys.signPk,
    identityVersion: 1, masterSignPk: budi.master.publicKey, cert: ok.cert };
  assert.ok(e.certValid(rec));

  const history = { conversations: { c1: [{ id: 'm1', text: 'pesan lama' }] } };
  const bundle = e.sealHistory(history, link.ephPk);
  assert.deepEqual(e.openHistory(bundle.data, bundle.sealedKey, link.ephPk, link.ephSk), history);
  const other = e.createLinkRequest(laptop.keys, randomUUID());
  assert.throws(() => e.openHistory(bundle.data, bundle.sealedKey, other.ephPk, other.ephSk), /history key/);
});

test('signed blobs authenticate P2P call offers', () => {
  const alice = makeUser(1), mallory = makeUser(1);
  const fp = 'sha-256 AB:CD:EF';
  const sig = e.signBlob(alice.devices[0].keys, 'call-offer:123', fp);
  assert.ok(e.verifyBlob(record(alice, alice.devices[0]), 'call-offer:123', fp, sig, memoryTrustStore()));
  assert.ok(!e.verifyBlob(record(alice, alice.devices[0]), 'call-offer:123', 'sha-256 00:11', sig, memoryTrustStore()));
  assert.ok(!e.verifyBlob(record(alice, alice.devices[0]), 'call-offer:999', fp, sig, memoryTrustStore()));
  assert.ok(!e.verifyBlob(record(mallory, mallory.devices[0]), 'call-offer:123', fp, sig, memoryTrustStore()));
});

test('revocation signatures, safety numbers, attachments, call keys', () => {
  const budi = makeUser(1);
  const sig = e.signRevocation(budi.master, budi.id, budi.devices[0].keys.deviceId);
  assert.ok(e.verifyRevocation(budi.master.publicKey, budi.id, budi.devices[0].keys.deviceId, sig));
  assert.ok(!e.verifyRevocation(e.generateMasterKey().publicKey, budi.id, budi.devices[0].keys.deviceId, sig));
  const a = { userId: randomUUID(), masterSignPk: e.generateMasterKey().publicKey };
  const b = { userId: randomUUID(), masterSignPk: e.generateMasterKey().publicKey };
  assert.equal(e.safetyNumber(a, b), e.safetyNumber(b, a));
  assert.match(e.safetyNumber(a, b), /^(\d{5} ){11}\d{5}$/);
  const file = new Uint8Array(300_000).map((_, i) => i % 251);
  const enc = e.encryptAttachment(file);
  assert.deepEqual(e.decryptAttachment(enc.data, enc.key), file);
  assert.equal(e.unb64(e.generateCallKey()).length, 32);
});

test('fan-out for a 64-member group of direct recipients stays fast', () => {
  const sender = makeUser(1);
  const members = Array.from({ length: 64 }, () => makeUser(3));
  const t0 = performance.now();
  const res = e.encryptPairwise({ conversationId: randomUUID(), messageId: randomUUID(), sender: sender.devices[0].keys,
    recipients: all(...members), payload: { t: 'text', text: 'x' }, trust: memoryTrustStore() });
  assert.equal(res.keys.length, 192);
  assert.ok(performance.now() - t0 < 3000);
});
