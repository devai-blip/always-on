/**
 * AO-E2E v2 — end-to-end encryption for every Always On conversation, multi-device.
 *
 * Keys
 *  - Master signing key (Ed25519), one per user, published in `user_identities`.
 *    It certifies every device of that user.
 *  - Per device: X25519 box key, Ed25519 signing key, and a signed X25519 prekey
 *    that is replaced every week. Old prekey secrets are erased after two weeks.
 *
 * Direct chats (pairwise, kind 'e2e')
 *  - Fresh message key K and a fresh ephemeral X25519 key per message.
 *  - Payload sealed with XChaCha20-Poly1305(K); AD binds conversation, message,
 *    sender device and the ephemeral key.
 *  - K boxed from the ephemeral key to each recipient device's current prekey.
 *  - The sender device signs the envelope (Ed25519), so recipients know which
 *    certified device sent it.
 *  - Forward secrecy: the ephemeral secret is never stored, prekey secrets are
 *    erased after rotation, and devices ask the server to delete the wrapped keys
 *    they have opened. Stealing a device's keys later does not open old messages
 *    kept on the server.
 *
 * Groups and channels (sender keys, kind 'group')
 *  - Each sender device has a chain key per conversation, handed once to every
 *    member device over the pairwise channel ('skdm' payload).
 *  - Message keys come from a one-way hash ratchet, so a leaked chain key cannot
 *    open earlier messages. Every message is signed by the sender device.
 *  - A member removal bumps the conversation epoch; senders start new chains.
 *  - One ciphertext per message regardless of group size: large groups and
 *    channels stay end-to-end encrypted.
 *
 * Trust: device certificates verify against the master key pinned on first
 * contact; a changed master key is reported, never silently accepted.
 *
 * Linking: QR with a hash of the new device's keys; the approving device seals
 * the master secret and an encrypted history bundle to the new device.
 *
 * Only libsodium functions that react-native-libsodium implements are used.
 */

export type B64 = string;

/** The subset of the libsodium-wrappers API this module needs. */
export interface Sodium {
  ready?: Promise<unknown>;
  crypto_sign_keypair(): { publicKey: Uint8Array; privateKey: Uint8Array };
  crypto_sign_detached(message: Uint8Array, privateKey: Uint8Array): Uint8Array;
  crypto_sign_verify_detached(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): boolean;
  crypto_box_keypair(): { publicKey: Uint8Array; privateKey: Uint8Array };
  crypto_box_easy(message: Uint8Array, nonce: Uint8Array, publicKey: Uint8Array, privateKey: Uint8Array): Uint8Array;
  crypto_box_open_easy(ciphertext: Uint8Array, nonce: Uint8Array, publicKey: Uint8Array, privateKey: Uint8Array): Uint8Array;
  crypto_box_seal(message: Uint8Array, publicKey: Uint8Array): Uint8Array;
  crypto_box_seal_open(ciphertext: Uint8Array, publicKey: Uint8Array, privateKey: Uint8Array): Uint8Array;
  crypto_aead_xchacha20poly1305_ietf_keygen(): Uint8Array;
  crypto_aead_xchacha20poly1305_ietf_encrypt(
    message: Uint8Array, additionalData: Uint8Array | null, secretNonce: null,
    publicNonce: Uint8Array, key: Uint8Array): Uint8Array;
  crypto_aead_xchacha20poly1305_ietf_decrypt(
    secretNonce: null, ciphertext: Uint8Array, additionalData: Uint8Array | null,
    publicNonce: Uint8Array, key: Uint8Array): Uint8Array;
  crypto_generichash(hashLength: number, message: Uint8Array, key?: Uint8Array | null): Uint8Array;
  randombytes_buf(length: number): Uint8Array;
  to_base64(input: Uint8Array, variant?: number): string;
  from_base64(input: string, variant?: number): Uint8Array;
  base64_variants?: { URLSAFE_NO_PADDING: number };
}

export interface MasterKey {
  publicKey: B64;
  /** 64-byte Ed25519 secret key (seed + public key). Never leaves the user's devices. */
  secretKey: B64;
}

export interface DeviceKeys {
  userId: string;
  deviceId: string;
  boxPk: B64;
  boxSk: B64;
  signPk: B64;
  signSk: B64;
}

/** A device as published by the server (public data only). */
export interface DeviceRecord {
  userId: string;
  deviceId: string;
  boxPk: B64;
  signPk: B64;
  cert: B64;
  identityVersion: number;
  /** The user's master public key that the server says belongs to this identity version. */
  masterSignPk: B64;
}

export interface Pin {
  masterSignPk: B64;
  identityVersion: number;
}

/** Pinned master keys of other users (trust on first use). Persist it on the device. */
export interface TrustStore {
  get(userId: string): Pin | undefined;
  set(userId: string, pin: Pin): void;
}

export type TrustStatus = 'new' | 'trusted' | 'changed' | 'bad-signature';

export type Payload =
  | { t: 'text'; text: string; replyTo?: string; forwarded?: boolean; mentions?: string[] }
  | { t: 'media'; path: string; key: B64; mime: string; size: number; name?: string;
      width?: number; height?: number; durationMs?: number; caption?: string; replyTo?: string;
      parts?: number; voice?: boolean }
  | { t: 'reaction'; target: string; emoji: string | null }
  | { t: 'edit'; target: string; text: string }
  | { t: 'delete'; target: string }
  | { t: 'call_key'; callId: string; key: B64 }
  | { t: 'skdm'; conversationId: string; keyId: string; chainKey: B64; iteration: number; epoch: number }
  | { t: 'system'; text: string };

/** Public data of a device plus its current signed prekey, as returned by `conversation_devices`. */
export interface RecipientDevice extends DeviceRecord {
  prekey?: { id: string; pk: B64; sig: B64 } | null;
}

export interface Prekey { id: string; pk: B64; sk: B64; createdAt: number }

export interface WrappedKey {
  deviceId: string;
  recipientId: string;
  prekeyId: string | null;
  wrapped: B64;
}

export interface EncryptResult {
  ciphertext: B64;
  ephPk: B64;
  signature: B64;
  keys: WrappedKey[];
  /** Devices that were not used, with the reason. Show a warning if this has entries. */
  skipped: { deviceId: string; userId: string; reason: TrustStatus | 'bad-prekey' }[];
}

/** My own sender key for one conversation. */
export interface SenderKeyState {
  keyId: string;
  chainKey: B64;
  iteration: number;
  epoch: number;
  createdAt: number;
}

/** What I keep for another device's sender key. */
export interface ReceiverKeyState {
  keyId: string;
  senderDeviceId: string;
  chainKey: B64;
  iteration: number;
  epoch: number;
  skipped: Record<number, B64>;
}

export interface GroupEnvelope {
  ciphertext: B64;
  signature: B64;
  keyId: string;
  iteration: number;
  epoch: number;
}

export class E2EEError extends Error {
  constructor(public code:
    | 'BAD_CERT' | 'IDENTITY_CHANGED' | 'WRAPPER_NOT_ALLOWED' | 'DECRYPT_FAILED'
    | 'BAD_LINK' | 'BAD_PAYLOAD' | 'TOO_LARGE' | 'BAD_SIGNATURE' | 'NO_PREKEY' | 'UNKNOWN_SENDER_KEY'
    | 'OLD_MESSAGE' | 'TOO_FAR_AHEAD', message?: string) {
    super(message ?? code);
    this.name = 'E2EEError';
  }
}

const VERSION = 'AOv2';
const MAX_SKIP = 2000;
const MAX_STORED_SKIPPED = 500;
const MAX_ATTACHMENT_BYTES = 100 * 1024 * 1024;

// ---------------------------------------------------------------- byte helpers

export function utf8Encode(s: string): Uint8Array {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      const d = s.charCodeAt(i + 1);
      if (d >= 0xdc00 && d <= 0xdfff) {
        c = 0x10000 + ((c - 0xd800) << 10) + (d - 0xdc00);
        i++;
      }
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
    else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
    else out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
  }
  return Uint8Array.from(out);
}

export function utf8Decode(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length;) {
    const c = b[i++];
    let cp: number;
    if (c < 0x80) cp = c;
    else if (c < 0xe0) cp = ((c & 31) << 6) | (b[i++] & 63);
    else if (c < 0xf0) cp = ((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    else cp = ((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
    if (cp > 0xffff) {
      cp -= 0x10000;
      s += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 1023));
    } else s += String.fromCharCode(cp);
  }
  return s;
}

export function concatBytes(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

// ---------------------------------------------------------------- the module

export function createE2EE(sodium: Sodium) {
  const variant = sodium.base64_variants?.URLSAFE_NO_PADDING;
  const b64 = (u: Uint8Array): B64 => (variant === undefined ? sodium.to_base64(u) : sodium.to_base64(u, variant));
  const unb64 = (s: B64): Uint8Array => (variant === undefined ? sodium.from_base64(s) : sodium.from_base64(s, variant));
  const NONCE = 24; // crypto_box and XChaCha20 both use 24-byte nonces

  const deviceCertMessage = (r: Pick<DeviceRecord, 'userId' | 'deviceId' | 'boxPk' | 'signPk' | 'identityVersion'>) =>
    utf8Encode(`${VERSION}|device|${r.userId}|${r.deviceId}|${r.boxPk}|${r.signPk}|${r.identityVersion}`);
  const revokeMessage = (userId: string, deviceId: string) => utf8Encode(`${VERSION}|revoke|${userId}|${deviceId}`);
  const messageAD = (conversationId: string, messageId: string, senderDeviceId: string) =>
    utf8Encode(`${VERSION}|msg|${conversationId}|${messageId}|${senderDeviceId}`);

  function generateMasterKey(): MasterKey {
    const kp = sodium.crypto_sign_keypair();
    return { publicKey: b64(kp.publicKey), secretKey: b64(kp.privateKey) };
  }

  function generateDeviceKeys(userId: string, deviceId: string): DeviceKeys {
    const box = sodium.crypto_box_keypair();
    const sign = sodium.crypto_sign_keypair();
    return {
      userId, deviceId,
      boxPk: b64(box.publicKey), boxSk: b64(box.privateKey),
      signPk: b64(sign.publicKey), signSk: b64(sign.privateKey),
    };
  }

  function certifyDevice(master: MasterKey,
    d: Pick<DeviceRecord, 'userId' | 'deviceId' | 'boxPk' | 'signPk' | 'identityVersion'>): B64 {
    return b64(sodium.crypto_sign_detached(deviceCertMessage(d), unb64(master.secretKey)));
  }

  function signRevocation(master: MasterKey, userId: string, deviceId: string): B64 {
    return b64(sodium.crypto_sign_detached(revokeMessage(userId, deviceId), unb64(master.secretKey)));
  }

  function verifyRevocation(masterSignPk: B64, userId: string, deviceId: string, sig: B64): boolean {
    try {
      return sodium.crypto_sign_verify_detached(unb64(sig), revokeMessage(userId, deviceId), unb64(masterSignPk));
    } catch { return false; }
  }

  function certValid(d: DeviceRecord): boolean {
    try {
      return sodium.crypto_sign_verify_detached(unb64(d.cert), deviceCertMessage(d), unb64(d.masterSignPk));
    } catch { return false; }
  }

  /**
   * Checks a device against its certificate and the pinned master key.
   * First contact pins the key ('new'). A different key later is 'changed'.
   */
  function checkDevice(d: DeviceRecord, trust: TrustStore): TrustStatus {
    if (!certValid(d)) return 'bad-signature';
    const pin = trust.get(d.userId);
    if (!pin) {
      trust.set(d.userId, { masterSignPk: d.masterSignPk, identityVersion: d.identityVersion });
      return 'new';
    }
    return pin.masterSignPk === d.masterSignPk ? 'trusted' : 'changed';
  }

  /** Accept a changed identity after the user has seen the warning (e.g. compared safety numbers). */
  function acceptIdentity(trust: TrustStore, userId: string, masterSignPk: B64, identityVersion: number) {
    trust.set(userId, { masterSignPk, identityVersion });
  }

  const hash = (u: Uint8Array) => sodium.crypto_generichash(32, u);
  const kdf = (chainKey: Uint8Array, constant: number) => sodium.crypto_generichash(32, Uint8Array.of(constant), chainKey);

  function sign(device: DeviceKeys, message: string): B64 {
    return b64(sodium.crypto_sign_detached(utf8Encode(message), unb64(device.signSk)));
  }
  function verify(record: DeviceRecord, message: string, sig: B64): boolean {
    try { return sodium.crypto_sign_verify_detached(unb64(sig), utf8Encode(message), unb64(record.signPk)); }
    catch { return false; }
  }

  // ---------------------------------------------------------- prekeys

  const prekeyMessage = (userId: string, deviceId: string, id: string, pk: B64) => `${VERSION}|prekey|${userId}|${deviceId}|${id}|${pk}`;

  /** New signed prekey. Publish {id, pk, sig}; keep {id, sk} on the device until it expires. */
  function generatePrekey(device: DeviceKeys, id: string): { prekey: Prekey; published: { id: string; pk: B64; sig: B64 } } {
    const kp = sodium.crypto_box_keypair();
    const pk = b64(kp.publicKey);
    return {
      prekey: { id, pk, sk: b64(kp.privateKey), createdAt: Date.now() },
      published: { id, pk, sig: sign(device, prekeyMessage(device.userId, device.deviceId, id, pk)) },
    };
  }

  function prekeyValid(d: RecipientDevice): boolean {
    return !!d.prekey && verify(d, prekeyMessage(d.userId, d.deviceId, d.prekey.id, d.prekey.pk), d.prekey.sig);
  }

  // ---------------------------------------------------------- direct (pairwise) messages

  const pairAD = (c: string, m: string, sd: string, eph: B64) => utf8Encode(`${VERSION}|msg|${c}|${m}|${sd}|${eph}`);
  const pairSigMsg = (c: string, m: string, sd: string, eph: B64, ct: Uint8Array) =>
    `${VERSION}|env|${c}|${m}|${sd}|${eph}|${b64(hash(ct))}`;

  function encryptPairwise(args: {
    conversationId: string; messageId: string; sender: DeviceKeys; recipients: RecipientDevice[];
    payload: Payload; trust: TrustStore;
  }): EncryptResult {
    const { conversationId, messageId, sender, recipients, payload, trust } = args;
    const key = sodium.crypto_aead_xchacha20poly1305_ietf_keygen();
    const eph = sodium.crypto_box_keypair();
    const ephPk = b64(eph.publicKey);
    const nonce = sodium.randombytes_buf(NONCE);
    const ct = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(
      utf8Encode(JSON.stringify(payload)), pairAD(conversationId, messageId, sender.deviceId, ephPk), null, nonce, key);
    const ciphertext = concatBytes(nonce, ct);

    const keys: WrappedKey[] = [];
    const skipped: EncryptResult['skipped'] = [];
    const seen = new Set<string>();
    for (const d of recipients) {
      if (seen.has(d.deviceId)) continue;
      seen.add(d.deviceId);
      const status = checkDevice(d, trust);
      if (status === 'bad-signature' || status === 'changed') {
        skipped.push({ deviceId: d.deviceId, userId: d.userId, reason: status });
        continue;
      }
      // a device without a valid prekey still gets the message on its identity key (no forward secrecy for it)
      let target = unb64(d.boxPk);
      let prekeyId: string | null = null;
      if (d.prekey) {
        if (!prekeyValid(d)) { skipped.push({ deviceId: d.deviceId, userId: d.userId, reason: 'bad-prekey' }); continue; }
        target = unb64(d.prekey.pk);
        prekeyId = d.prekey.id;
      }
      const n = sodium.randombytes_buf(NONCE);
      keys.push({ deviceId: d.deviceId, recipientId: d.userId, prekeyId,
        wrapped: b64(concatBytes(n, sodium.crypto_box_easy(key, n, target, eph.privateKey))) });
    }
    eph.privateKey.fill(0);
    return {
      ciphertext: b64(ciphertext), ephPk, keys, skipped,
      signature: sign(sender, pairSigMsg(conversationId, messageId, sender.deviceId, ephPk, ciphertext)),
    };
  }

  function decryptPairwise(args: {
    conversationId: string; messageId: string; senderUserId: string; senderDevice: DeviceRecord;
    ciphertext: B64; ephPk: B64; signature: B64; wrapped: B64; prekeyId: string | null;
    me: DeviceKeys; prekeySecret: (id: string) => B64 | undefined; trust: TrustStore;
  }): Payload {
    const { conversationId, messageId, senderUserId, senderDevice, ciphertext, ephPk, signature, wrapped, prekeyId, me, prekeySecret, trust } = args;
    if (senderDevice.userId !== senderUserId) throw new E2EEError('WRAPPER_NOT_ALLOWED', 'sender device belongs to someone else');
    const status = checkDevice(senderDevice, trust);
    if (status === 'bad-signature') throw new E2EEError('BAD_CERT');
    if (status === 'changed') throw new E2EEError('IDENTITY_CHANGED');
    const c = unb64(ciphertext);
    if (!verify(senderDevice, pairSigMsg(conversationId, messageId, senderDevice.deviceId, ephPk, c), signature)) {
      throw new E2EEError('BAD_SIGNATURE');
    }
    const sk = prekeyId ? prekeySecret(prekeyId) : me.boxSk;
    if (!sk) throw new E2EEError('NO_PREKEY', 'the key for this message was already erased on this device');
    const w = unb64(wrapped);
    let key: Uint8Array;
    try {
      key = sodium.crypto_box_open_easy(w.subarray(NONCE), w.subarray(0, NONCE), unb64(ephPk), unb64(sk));
    } catch { throw new E2EEError('DECRYPT_FAILED', 'cannot open message key'); }
    let plain: Uint8Array;
    try {
      plain = sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(
        null, c.subarray(NONCE), pairAD(conversationId, messageId, senderDevice.deviceId, ephPk), c.subarray(0, NONCE), key);
    } catch { throw new E2EEError('DECRYPT_FAILED', 'message authentication failed'); }
    return parsePayload(plain);
  }

  function parsePayload(plain: Uint8Array): Payload {
    try {
      const p = JSON.parse(utf8Decode(plain)) as Payload;
      if (!p || typeof p !== 'object' || typeof (p as { t?: unknown }).t !== 'string') throw new Error();
      return p;
    } catch { throw new E2EEError('BAD_PAYLOAD'); }
  }

  // ---------------------------------------------------------- groups & channels (sender keys)

  function createSenderKey(keyId: string, epoch: number): SenderKeyState {
    return { keyId, chainKey: b64(sodium.randombytes_buf(32)), iteration: 0, epoch, createdAt: Date.now() };
  }

  /** The pairwise payload that hands my current chain position to another device. */
  function senderKeyDistribution(conversationId: string, state: SenderKeyState): Payload {
    return { t: 'skdm', conversationId, keyId: state.keyId, chainKey: state.chainKey, iteration: state.iteration, epoch: state.epoch };
  }

  function receiverFromDistribution(senderDeviceId: string, p: Extract<Payload, { t: 'skdm' }>): ReceiverKeyState {
    return { keyId: p.keyId, senderDeviceId, chainKey: p.chainKey, iteration: p.iteration, epoch: p.epoch, skipped: {} };
  }

  const groupAD = (c: string, m: string, sd: string, k: string, i: number, e: number) =>
    utf8Encode(`${VERSION}|grp|${c}|${m}|${sd}|${k}|${i}|${e}`);
  const groupSigMsg = (c: string, m: string, sd: string, k: string, i: number, e: number, ct: Uint8Array) =>
    `${VERSION}|genv|${c}|${m}|${sd}|${k}|${i}|${e}|${b64(hash(ct))}`;

  function groupEncrypt(args: { conversationId: string; messageId: string; sender: DeviceKeys; state: SenderKeyState; payload: Payload }):
    { envelope: GroupEnvelope; next: SenderKeyState } {
    const { conversationId, messageId, sender, state, payload } = args;
    const ck = unb64(state.chainKey);
    const mk = kdf(ck, 1);
    const nextChain = kdf(ck, 2);
    const nonce = sodium.randombytes_buf(NONCE);
    const ct = concatBytes(nonce, sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(
      utf8Encode(JSON.stringify(payload)), groupAD(conversationId, messageId, sender.deviceId, state.keyId, state.iteration, state.epoch),
      null, nonce, mk));
    mk.fill(0);
    return {
      envelope: {
        ciphertext: b64(ct), keyId: state.keyId, iteration: state.iteration, epoch: state.epoch,
        signature: sign(sender, groupSigMsg(conversationId, messageId, sender.deviceId, state.keyId, state.iteration, state.epoch, ct)),
      },
      next: { ...state, chainKey: b64(nextChain), iteration: state.iteration + 1 },
    };
  }

  function groupDecrypt(args: {
    conversationId: string; messageId: string; senderUserId: string; senderDevice: DeviceRecord;
    envelope: GroupEnvelope; state: ReceiverKeyState; trust: TrustStore;
  }): { payload: Payload; next: ReceiverKeyState } {
    const { conversationId, messageId, senderUserId, senderDevice, envelope: env, state, trust } = args;
    if (senderDevice.userId !== senderUserId || state.senderDeviceId !== senderDevice.deviceId || state.keyId !== env.keyId) {
      throw new E2EEError('WRAPPER_NOT_ALLOWED', 'sender key does not belong to this sender');
    }
    const status = checkDevice(senderDevice, trust);
    if (status === 'bad-signature') throw new E2EEError('BAD_CERT');
    if (status === 'changed') throw new E2EEError('IDENTITY_CHANGED');
    const ct = unb64(env.ciphertext);
    if (!verify(senderDevice, groupSigMsg(conversationId, messageId, senderDevice.deviceId, env.keyId, env.iteration, env.epoch, ct), env.signature)) {
      throw new E2EEError('BAD_SIGNATURE');
    }
    const next: ReceiverKeyState = { ...state, skipped: { ...state.skipped } };
    let mk: Uint8Array;
    if (env.iteration < state.iteration) {
      const stored = next.skipped[env.iteration];
      if (!stored) throw new E2EEError('OLD_MESSAGE', 'message key already used or erased');
      mk = unb64(stored);
      delete next.skipped[env.iteration];
    } else {
      if (env.iteration - state.iteration > MAX_SKIP) throw new E2EEError('TOO_FAR_AHEAD');
      let ck = unb64(state.chainKey);
      for (let i = state.iteration; i < env.iteration; i++) {
        next.skipped[i] = b64(kdf(ck, 1));
        ck = kdf(ck, 2);
      }
      mk = kdf(ck, 1);
      next.chainKey = b64(kdf(ck, 2));
      next.iteration = env.iteration + 1;
      const keys = Object.keys(next.skipped).map(Number).sort((x, y) => x - y);
      for (const k of keys.slice(0, Math.max(0, keys.length - MAX_STORED_SKIPPED))) delete next.skipped[k];
    }
    let plain: Uint8Array;
    try {
      plain = sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(null, ct.subarray(NONCE),
        groupAD(conversationId, messageId, senderDevice.deviceId, env.keyId, env.iteration, env.epoch), ct.subarray(0, NONCE), mk);
    } catch { throw new E2EEError('DECRYPT_FAILED', 'message authentication failed'); }
    return { payload: parsePayload(plain), next };
  }

  // ---------------------------------------------------------- signed blobs (P2P call setup) & history bundles

  /** Sign arbitrary data with this device, e.g. the DTLS fingerprint of a P2P call offer. */
  function signBlob(device: DeviceKeys, label: string, data: string): B64 {
    return sign(device, `${VERSION}|blob|${label}|${data}`);
  }
  function verifyBlob(record: DeviceRecord, label: string, data: string, sig: B64, trust: TrustStore): boolean {
    const status = checkDevice(record, trust);
    if (status === 'bad-signature' || status === 'changed') return false;
    return verify(record, `${VERSION}|blob|${label}|${data}`, sig);
  }

  /** Encrypt a history bundle for a new device; the key goes to the device sealed to its one-time link key. */
  function sealHistory(json: unknown, ephPk: B64): { data: Uint8Array; sealedKey: B64 } {
    const enc = encryptAttachment(utf8Encode(JSON.stringify(json)));
    return { data: enc.data, sealedKey: b64(sodium.crypto_box_seal(unb64(enc.key), unb64(ephPk))) };
  }
  function openHistory(data: Uint8Array, sealedKey: B64, ephPk: B64, ephSk: B64): unknown {
    let key: Uint8Array;
    try { key = sodium.crypto_box_seal_open(unb64(sealedKey), unb64(ephPk), unb64(ephSk)); }
    catch { throw new E2EEError('BAD_LINK', 'cannot open the history key'); }
    return JSON.parse(utf8Decode(decryptAttachment(data, b64(key))));
  }

  // ------------------------------------------------------------ device linking

  interface LinkQr { v: 1; r: string; h: B64 }

  function linkHash(req: { ephPk: B64; deviceId: string; boxPk: B64; signPk: B64 }): B64 {
    return b64(sodium.crypto_generichash(32,
      utf8Encode(`${VERSION}|link|${req.ephPk}|${req.deviceId}|${req.boxPk}|${req.signPk}`)));
  }

  /** On the NEW device: one-time key + the QR text to show. */
  function createLinkRequest(device: DeviceKeys, requestId: string) {
    const eph = sodium.crypto_box_keypair();
    const ephPk = b64(eph.publicKey);
    const qr: LinkQr = { v: 1, r: requestId, h: linkHash({ ephPk, deviceId: device.deviceId, boxPk: device.boxPk, signPk: device.signPk }) };
    return { ephPk, ephSk: b64(eph.privateKey), qrText: 'aolink:' + b64(utf8Encode(JSON.stringify(qr))) };
  }

  function parseLinkQr(qrText: string): LinkQr {
    if (!qrText.startsWith('aolink:')) throw new E2EEError('BAD_LINK', 'not an Always On link code');
    try {
      const q = JSON.parse(utf8Decode(unb64(qrText.slice(7)))) as LinkQr;
      if (q.v !== 1 || typeof q.r !== 'string' || typeof q.h !== 'string') throw new Error();
      return q;
    } catch {
      throw new E2EEError('BAD_LINK', 'unreadable link code');
    }
  }

  /**
   * On an EXISTING device, after scanning the QR and loading the request row:
   * checks that the server-relayed keys match the QR, certifies the new device
   * and seals the master secret to its one-time key.
   */
  function approveLink(args: {
    qrText: string;
    request: { id: string; ephPk: B64; deviceId: string; boxPk: B64; signPk: B64 };
    master: MasterKey;
    userId: string;
    identityVersion: number;
  }): { cert: B64; sealedMaster: B64 } {
    const { qrText, request, master, userId, identityVersion } = args;
    const q = parseLinkQr(qrText);
    if (q.r !== request.id) throw new E2EEError('BAD_LINK', 'code is for another request');
    if (!equalBytes(unb64(q.h), unb64(linkHash(request)))) {
      throw new E2EEError('BAD_LINK', 'keys do not match the code on the new device');
    }
    const cert = certifyDevice(master, { userId, deviceId: request.deviceId, boxPk: request.boxPk, signPk: request.signPk, identityVersion });
    const sealedMaster = b64(sodium.crypto_box_seal(unb64(master.secretKey), unb64(request.ephPk)));
    return { cert, sealedMaster };
  }

  /** On the NEW device: open the sealed master key and check it is the published one. */
  function completeLink(args: { sealedMaster: B64; ephPk: B64; ephSk: B64; expectedMasterPk: B64 }): MasterKey {
    let sk: Uint8Array;
    try {
      sk = sodium.crypto_box_seal_open(unb64(args.sealedMaster), unb64(args.ephPk), unb64(args.ephSk));
    } catch {
      throw new E2EEError('BAD_LINK', 'cannot open the master key');
    }
    if (sk.length !== 64) throw new E2EEError('BAD_LINK');
    const pk = sk.subarray(32); // libsodium Ed25519 secret key = seed || public key
    if (!equalBytes(pk, unb64(args.expectedMasterPk))) throw new E2EEError('BAD_LINK', 'master key mismatch');
    // prove the secret key really produces signatures for that public key
    const probe = utf8Encode(`${VERSION}|probe`);
    if (!sodium.crypto_sign_verify_detached(sodium.crypto_sign_detached(probe, sk), probe, pk)) {
      throw new E2EEError('BAD_LINK');
    }
    return { publicKey: b64(pk), secretKey: b64(sk) };
  }

  // ------------------------------------------------------------ verification UX

  function fingerprintDigits(userId: string, masterSignPk: B64): string {
    let h = utf8Encode(`${VERSION}|fp|${userId}|${masterSignPk}`);
    for (let i = 0; i < 2000; i++) h = sodium.crypto_generichash(32, concatBytes(h, unb64(masterSignPk)));
    let out = '';
    for (let i = 0; i < 6; i++) {
      const chunk = h.subarray(i * 5, i * 5 + 5);
      const n = ((chunk[0] * 2 ** 32) + (chunk[1] << 24 >>> 0) + (chunk[2] << 16) + (chunk[3] << 8) + chunk[4]) % 100000;
      out += n.toString().padStart(5, '0');
    }
    return out;
  }

  /** 60-digit safety number, identical on both sides; compare it in person or by voice. */
  function safetyNumber(a: { userId: string; masterSignPk: B64 }, b: { userId: string; masterSignPk: B64 }): string {
    const [x, y] = a.userId < b.userId ? [a, b] : [b, a];
    const digits = fingerprintDigits(x.userId, x.masterSignPk) + fingerprintDigits(y.userId, y.masterSignPk);
    return digits.match(/.{5}/g)!.join(' ');
  }

  // ------------------------------------------------------------ attachments & calls

  /** Encrypt a file before upload to `chat-media`. The key travels inside the E2E message. */
  function encryptAttachment(bytes: Uint8Array): { data: Uint8Array; key: B64 } {
    if (bytes.length > MAX_ATTACHMENT_BYTES) throw new E2EEError('TOO_LARGE');
    const key = sodium.crypto_aead_xchacha20poly1305_ietf_keygen();
    const nonce = sodium.randombytes_buf(NONCE);
    const ct = sodium.crypto_aead_xchacha20poly1305_ietf_encrypt(bytes, utf8Encode(`${VERSION}|file`), null, nonce, key);
    return { data: concatBytes(nonce, ct), key: b64(key) };
  }

  function decryptAttachment(data: Uint8Array, key: B64): Uint8Array {
    try {
      return sodium.crypto_aead_xchacha20poly1305_ietf_decrypt(
        null, data.subarray(NONCE), utf8Encode(`${VERSION}|file`), data.subarray(0, NONCE), unb64(key));
    } catch {
      throw new E2EEError('DECRYPT_FAILED', 'attachment authentication failed');
    }
  }

  /** Random media key for a call; send it as a `call_key` payload to the conversation. */
  function generateCallKey(): B64 {
    return b64(sodium.randombytes_buf(32));
  }

  return {
    b64, unb64,
    generateMasterKey, generateDeviceKeys, certifyDevice, certValid, checkDevice, acceptIdentity,
    signRevocation, verifyRevocation,
    generatePrekey, prekeyValid, encryptPairwise, decryptPairwise,
    createSenderKey, senderKeyDistribution, receiverFromDistribution, groupEncrypt, groupDecrypt,
    signBlob, verifyBlob, sealHistory, openHistory,
    createLinkRequest, parseLinkQr, approveLink, completeLink,
    safetyNumber, encryptAttachment, decryptAttachment, generateCallKey,
  };
}

export type E2EE = ReturnType<typeof createE2EE>;

/** Simple in-memory TrustStore; wrap it with persistence in the app. */
export function memoryTrustStore(initial?: Record<string, Pin>): TrustStore & { dump(): Record<string, Pin> } {
  const m = new Map<string, Pin>(Object.entries(initial ?? {}));
  return {
    get: (u) => m.get(u),
    set: (u, p) => { m.set(u, p); },
    dump: () => Object.fromEntries(m),
  };
}
