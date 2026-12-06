// App side of AO-E2E v2: keys, prekey rotation, device linking + history bundle,
// pairwise (direct) and sender-key (group/channel) messaging, local encrypted cache,
// delivery acks (server forgets the keys), typing and receipts.
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import sodium from 'react-native-libsodium';
import {
  createE2EE, E2EEError,
  type DeviceKeys, type DeviceRecord, type E2EE, type MasterKey, type Payload, type Pin, type Prekey,
  type ReceiverKeyState, type RecipientDevice, type SenderKeyState, type Sodium, type TrustStore,
} from '@always-on/e2ee';
import { supabase } from './supabase';
import { keystore } from './keystore';
import { store } from './store';
import { callKeys } from './callKeys';
import type { MessageRow } from './types';

// ---------------------------------------------------------------- setup

let lib: E2EE | null = null;
export async function crypto(): Promise<E2EE> {
  if (!lib) { await sodium.ready; lib = createE2EE(sodium as unknown as Sodium); }
  return lib;
}

export function uuid(): string {
  const b: Uint8Array = globalThis.crypto?.getRandomValues ? globalThis.crypto.getRandomValues(new Uint8Array(16)) : sodium.randombytes_buf(16);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

interface Secrets { device: DeviceKeys; master: MasterKey | null; identityVersion: number }
let userId: string | null = null;
let secrets: Secrets | null = null;
const platform = (Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'web') as 'ios' | 'android' | 'web';

class PersistentTrust implements TrustStore {
  private map = new Map<string, Pin>();
  private key = '';
  async load(uid: string) {
    this.key = `ao.trust.${uid}`;
    const raw = await AsyncStorage.getItem(this.key);
    this.map = new Map(Object.entries(raw ? (JSON.parse(raw) as Record<string, Pin>) : {}));
  }
  get(u: string) { return this.map.get(u); }
  set(u: string, p: Pin) { this.map.set(u, p); AsyncStorage.setItem(this.key, JSON.stringify(Object.fromEntries(this.map))).catch(() => {}); }
}
const trust = new PersistentTrust();
export const trustStore = () => trust;

const secretsKey = (uid: string) => `secrets.${uid}`;
async function saveSecrets(s: Secrets) { secrets = s; await keystore.set(secretsKey(s.device.userId), JSON.stringify(s)); }

export type SetupState = 'ready' | 'needs-identity' | 'needs-link' | 'revoked';

export async function initE2EE(uid: string): Promise<SetupState> {
  await crypto();
  userId = uid;
  await trust.load(uid);
  const raw = await keystore.get(secretsKey(uid));
  if (raw) {
    const s = JSON.parse(raw) as Secrets;
    const { data: row } = await supabase.from('devices').select('id, revoked_at').eq('id', s.device.deviceId).maybeSingle();
    if (row?.revoked_at) { await wipeLocal(uid); return 'revoked'; }
    if (row) {
      secrets = s;
      await supabase.from('devices').update({ last_seen_at: new Date().toISOString() }).eq('id', s.device.deviceId);
      ensurePrekey().catch(() => {});
      return 'ready';
    }
  }
  const { data: identity } = await supabase.from('user_identities').select('user_id').eq('user_id', uid).maybeSingle();
  return identity ? 'needs-link' : 'needs-identity';
}

async function wipeLocal(uid: string) {
  await keystore.remove(secretsKey(uid));
  await store.remove(`prekeys.${uid}`);
  secrets = null;
}

export const currentDeviceId = () => secrets?.device.deviceId ?? null;
export const currentUserId = () => userId;
export const holdsMasterKey = () => !!secrets?.master;
function ready(): { uid: string; s: Secrets } {
  if (!userId || !secrets) throw new Error('Perangkat ini belum siap untuk chat terenkripsi.');
  return { uid: userId, s: secrets };
}
function defaultDeviceName() { return platform === 'web' ? 'Browser' : platform === 'ios' ? 'iPhone / iPad' : 'Android'; }

export async function createIdentity(deviceName = defaultDeviceName()) {
  const e = await crypto();
  if (!userId) throw new Error('not signed in');
  const master = e.generateMasterKey();
  const device = e.generateDeviceKeys(userId, uuid());
  const { error } = await supabase.from('user_identities').insert({ user_id: userId, master_sign_pk: master.publicKey, version: 1 });
  if (error) throw error;
  await registerDevice(device, master, 1, deviceName);
  trust.set(userId, { masterSignPk: master.publicKey, identityVersion: 1 });
  await saveSecrets({ device, master, identityVersion: 1 });
  await ensurePrekey(true);
}

export async function resetIdentity(deviceName = defaultDeviceName()) {
  const e = await crypto();
  if (!userId) throw new Error('not signed in');
  const { data: cur } = await supabase.from('user_identities').select('version').eq('user_id', userId).single();
  const version = (cur?.version ?? 0) + 1;
  const master = e.generateMasterKey();
  const device = e.generateDeviceKeys(userId, uuid());
  await supabase.from('devices').update({ revoked_at: new Date().toISOString() }).eq('user_id', userId).is('revoked_at', null);
  const { error } = await supabase.from('user_identities').update({ master_sign_pk: master.publicKey, version }).eq('user_id', userId);
  if (error) throw error;
  await registerDevice(device, master, version, deviceName);
  trust.set(userId, { masterSignPk: master.publicKey, identityVersion: version });
  await saveSecrets({ device, master, identityVersion: version });
  await ensurePrekey(true);
}

async function registerDevice(device: DeviceKeys, master: MasterKey, version: number, name: string, plat: string = platform) {
  const e = await crypto();
  const cert = e.certifyDevice(master, { userId: device.userId, deviceId: device.deviceId, boxPk: device.boxPk, signPk: device.signPk, identityVersion: version });
  const { error } = await supabase.from('devices').insert({ id: device.deviceId, user_id: device.userId, name, platform: plat,
    box_pk: device.boxPk, sign_pk: device.signPk, cert, identity_version: version });
  if (error) throw error;
}

// ---------------------------------------------------------------- prekeys (forward secrecy)

const WEEK = 7 * 24 * 3600_000;
/** Publishes a fresh signed prekey weekly; prekey secrets older than two rotations are erased. */
export async function ensurePrekey(force = false) {
  const e = await crypto();
  const { uid, s } = ready();
  const list = (await store.get<Prekey[]>(`prekeys.${uid}`)) ?? [];
  const latest = list[list.length - 1];
  if (!force && latest && Date.now() - latest.createdAt < WEEK) return;
  const { prekey, published } = e.generatePrekey(s.device, uuid());
  const { error } = await supabase.from('device_prekeys').insert({ id: published.id, device_id: s.device.deviceId, user_id: uid,
    pk: published.pk, sig: published.sig, expires_at: new Date(Date.now() + WEEK + 24 * 3600_000).toISOString() });
  if (error) throw error;
  const keep = [...list, prekey].slice(-3);
  const erased = [...list, prekey].slice(0, -3);
  await store.set(`prekeys.${uid}`, keep);
  if (erased.length) await supabase.from('device_prekeys').delete().in('id', erased.map((p) => p.id));
}

async function prekeyLookup(): Promise<(id: string) => string | undefined> {
  const list = (await store.get<Prekey[]>(`prekeys.${userId}`)) ?? [];
  return (id) => list.find((p) => p.id === id)?.sk;
}

// ---------------------------------------------------------------- devices

const deviceCache = new Map<string, { at: number; rec: DeviceRecord }>();
export async function fetchDevices(ids: string[]): Promise<Map<string, DeviceRecord>> {
  const out = new Map<string, DeviceRecord>();
  const missing = ids.filter((id) => {
    const c = deviceCache.get(id);
    if (c && Date.now() - c.at < 5 * 60_000) { out.set(id, c.rec); return false; }
    return true;
  });
  if (missing.length) {
    const { data: devs } = await supabase.from('devices').select('id, user_id, box_pk, sign_pk, cert, identity_version, revoked_at').in('id', missing);
    const users = [...new Set((devs ?? []).map((d) => d.user_id))];
    const { data: ids2 } = users.length
      ? await supabase.from('user_identities').select('user_id, master_sign_pk, version').in('user_id', users)
      : { data: [] as { user_id: string; master_sign_pk: string; version: number }[] };
    const idMap = new Map((ids2 ?? []).map((i) => [i.user_id, i]));
    for (const d of devs ?? []) {
      const ident = idMap.get(d.user_id);
      if (!ident || ident.version !== d.identity_version) continue;
      const rec: DeviceRecord = { userId: d.user_id, deviceId: d.id, boxPk: d.box_pk, signPk: d.sign_pk, cert: d.cert,
        identityVersion: d.identity_version, masterSignPk: ident.master_sign_pk };
      deviceCache.set(d.id, { at: Date.now(), rec });
      out.set(d.id, rec);
    }
  }
  return out;
}

export async function listMyDevices() {
  const { uid } = ready();
  const { data } = await supabase.from('devices').select('id, name, platform, created_at, last_seen_at, revoked_at').eq('user_id', uid).order('created_at');
  return data ?? [];
}

export async function revokeDevice(deviceId: string) {
  const e = await crypto();
  const { uid, s } = ready();
  if (!s.master) throw new Error('Perangkat ini tidak memegang kunci utama.');
  const { error } = await supabase.from('devices').update({ revoked_at: new Date().toISOString(),
    revocation_sig: e.signRevocation(s.master, uid, deviceId) }).eq('id', deviceId);
  if (error) throw error;
  deviceCache.delete(deviceId);
}

export async function safetyNumberWith(otherUserId: string): Promise<string> {
  const e = await crypto();
  const { uid } = ready();
  const { data } = await supabase.from('user_identities').select('user_id, master_sign_pk').in('user_id', [uid, otherUserId]);
  const me = data?.find((d) => d.user_id === uid), other = data?.find((d) => d.user_id === otherUserId);
  if (!me || !other) throw new Error('Kontak ini belum mengaktifkan chat terenkripsi.');
  return e.safetyNumber({ userId: uid, masterSignPk: me.master_sign_pk }, { userId: otherUserId, masterSignPk: other.master_sign_pk });
}

export async function trustCurrentIdentity(otherUserId: string) {
  const e = await crypto();
  const { data } = await supabase.from('user_identities').select('master_sign_pk, version').eq('user_id', otherUserId).single();
  if (data) e.acceptIdentity(trust, otherUserId, data.master_sign_pk, data.version);
}

/** Sign / verify for P2P call setup. */
export async function signBlob(label: string, data: string) { const e = await crypto(); return e.signBlob(ready().s.device, label, data); }
export async function verifyBlob(fromUser: string, fromDevice: string, label: string, data: string, sig: string) {
  const e = await crypto();
  const rec = (await fetchDevices([fromDevice])).get(fromDevice);
  return !!rec && rec.userId === fromUser && e.verifyBlob(rec, label, data, sig, trust);
}

// ---------------------------------------------------------------- local message cache

export interface ChatMessage {
  id: string;
  conversationId: string;
  senderId: string | null;
  createdAt: string;
  payload?: Payload;
  error?: string;
  deleted?: boolean;
  edited?: boolean;
  reactions?: Record<string, string>;
  pending?: boolean;
}
const cacheKey = (conv: string) => `msgs.${userId}.${conv}`;
const MAX_CACHE = 3000;

export async function cachedMessages(conv: string): Promise<ChatMessage[]> {
  return (await store.get<ChatMessage[]>(cacheKey(conv))) ?? [];
}

/** Stores new messages and applies edits, reactions and deletes to their targets. */
async function cacheApply(conv: string, incoming: ChatMessage[]): Promise<ChatMessage[]> {
  return store.update<ChatMessage[]>(cacheKey(conv), (cur) => {
    const list = [...(cur ?? [])];
    const idx = new Map(list.map((m, i) => [m.id, i]));
    for (const m of incoming) {
      const p = m.payload;
      if (p?.t === 'reaction' || p?.t === 'edit' || p?.t === 'delete') {
        const ti = idx.get(p.target);
        if (ti === undefined) continue;
        const target = { ...list[ti] };
        if (p.t === 'reaction' && m.senderId) {
          const r = { ...(target.reactions ?? {}) };
          if (p.emoji) r[m.senderId] = p.emoji; else delete r[m.senderId];
          target.reactions = r;
        } else if (p.t === 'edit' && target.senderId === m.senderId && target.payload?.t === 'text') {
          target.payload = { ...target.payload, text: p.text }; target.edited = true;
        } else if (p.t === 'delete' && target.senderId === m.senderId) {
          target.payload = undefined; target.deleted = true;
        }
        list[ti] = target;
        continue;
      }
      if (p?.t === 'skdm' || p?.t === 'call_key') continue;
      const i = idx.get(m.id);
      if (i === undefined) { idx.set(m.id, list.length); list.push(m); } else list[i] = { ...list[i], ...m };
    }
    list.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    return list.slice(-MAX_CACHE);
  });
}

export async function searchCache(conv: string, q: string) {
  const s = q.toLowerCase();
  return (await cachedMessages(conv)).filter((m) => m.payload?.t === 'text' && m.payload.text.toLowerCase().includes(s));
}

// ---------------------------------------------------------------- sending

interface ConvInfo { kind: 'direct' | 'group' | 'channel'; epoch: number }
async function convInfo(conv: string): Promise<ConvInfo> {
  const { data, error } = await supabase.from('conversations').select('kind, member_epoch').eq('id', conv).single();
  if (error || !data) throw error ?? new Error('conversation not found');
  return { kind: data.kind, epoch: data.member_epoch };
}

async function recipients(conv: string): Promise<RecipientDevice[]> {
  const { data, error } = await supabase.rpc('conversation_devices', { p_conversation: conv });
  if (error) throw error;
  return (data ?? []).map((d: Record<string, string | number | null>) => ({
    userId: d.user_id as string, deviceId: d.device_id as string, boxPk: d.box_pk as string, signPk: d.sign_pk as string,
    cert: d.cert as string, identityVersion: d.identity_version as number, masterSignPk: d.master_sign_pk as string,
    prekey: d.prekey_id ? { id: d.prekey_id as string, pk: d.prekey_pk as string, sig: d.prekey_sig as string } : null,
  }));
}

export interface SendResult { messageId: string; skipped: { userId: string; reason: string }[] }
const visible = (p: Payload) => p.t === 'text' || p.t === 'media';

async function sendPairwise(conv: string, payload: Payload, devices: RecipientDevice[]): Promise<SendResult> {
  const e = await crypto();
  const { uid, s } = ready();
  const messageId = uuid();
  const res = e.encryptPairwise({ conversationId: conv, messageId, sender: s.device, recipients: devices, payload, trust });
  if (!res.keys.length) throw new Error('Tidak ada perangkat penerima yang terverifikasi.');
  const { error } = await supabase.from('messages').insert({ id: messageId, conversation_id: conv, sender_id: uid,
    sender_device_id: s.device.deviceId, kind: 'e2e', ciphertext: res.ciphertext, eph_pk: res.ephPk, signature: res.signature });
  if (error) throw error;
  const rows = res.keys.filter((k) => k.deviceId !== s.device.deviceId).map((k) => ({ message_id: messageId, device_id: k.deviceId,
    recipient_id: k.recipientId, conversation_id: conv, wrapper_device_id: s.device.deviceId, wrapped: k.wrapped, prekey_id: k.prekeyId }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error: kErr } = await supabase.from('message_keys').insert(rows.slice(i, i + 500));
    if (kErr) throw kErr;
  }
  return { messageId, skipped: res.skipped.map((x) => ({ userId: x.userId, reason: x.reason })) };
}

interface OutState { state: SenderKeyState; sentTo: string[] }
const outKey = (conv: string) => `skout.${userId}.${conv}`;
const inKey = (senderDevice: string, keyId: string) => `skin.${userId}.${senderDevice}.${keyId}`;

async function sendGroup(conv: string, info: ConvInfo, payload: Payload): Promise<SendResult> {
  const e = await crypto();
  const { uid, s } = ready();
  let out = await store.get<OutState>(outKey(conv));
  // a member left (epoch), the chain is long, or a week passed: start a new sender key
  if (!out || out.state.epoch !== info.epoch || out.state.iteration > 1000 || Date.now() - out.state.createdAt > WEEK) {
    out = { state: e.createSenderKey(uuid(), info.epoch), sentTo: [] };
  }
  const devices = await recipients(conv);
  const missing = devices.filter((d) => d.deviceId !== s.device.deviceId && !out!.sentTo.includes(d.deviceId));
  let skipped: SendResult['skipped'] = [];
  if (missing.length) {
    const r = await sendPairwise(conv, e.senderKeyDistribution(conv, out.state), missing);
    skipped = r.skipped;
    const bad = new Set(r.skipped.map((x) => x.userId));
    out.sentTo = [...out.sentTo, ...missing.filter((d) => !bad.has(d.userId)).map((d) => d.deviceId)];
  }
  const messageId = uuid();
  const { envelope, next } = e.groupEncrypt({ conversationId: conv, messageId, sender: s.device, state: out.state, payload });
  await store.set(outKey(conv), { state: next, sentTo: out.sentTo });
  const { error } = await supabase.from('messages').insert({ id: messageId, conversation_id: conv, sender_id: uid,
    sender_device_id: s.device.deviceId, kind: 'group', ciphertext: envelope.ciphertext, signature: envelope.signature,
    sk_key_id: envelope.keyId, sk_iteration: envelope.iteration, epoch: envelope.epoch });
  if (error) throw error;
  return { messageId, skipped };
}

export async function sendPayload(conv: string, payload: Payload): Promise<SendResult> {
  const { uid } = ready();
  const info = await convInfo(conv);
  const r = info.kind === 'direct' ? await sendPairwise(conv, payload, await recipients(conv)) : await sendGroup(conv, info, payload);
  if (info.kind === 'direct' && !r.skipped.length && r.messageId) { /* ok */ }
  await cacheApply(conv, [{ id: r.messageId, conversationId: conv, senderId: uid, createdAt: new Date().toISOString(), payload }]);
  if (visible(payload)) supabase.rpc('notify_message', { p_message: r.messageId }).then(() => {}, () => {});
  return r;
}

const PART = 45 * 1024 * 1024; // below the free plan's 50 MB per-file limit
/** Encrypt on the device, upload in ≤45 MB parts, send the key inside the E2E message. */
export async function sendAttachment(conv: string, bytes: Uint8Array, mime: string, name: string,
  extra: { width?: number; height?: number; durationMs?: number; voice?: boolean; caption?: string; replyTo?: string } = {}) {
  const e = await crypto();
  const enc = e.encryptAttachment(bytes);
  const path = `${conv}/${uuid()}`;
  const parts = Math.max(1, Math.ceil(enc.data.length / PART));
  for (let i = 0; i < parts; i++) {
    const name2 = parts === 1 ? path : `${path}.part-${String(i + 1).padStart(5, '0')}`;
    const { error } = await supabase.storage.from('chat-media').upload(name2, enc.data.subarray(i * PART, (i + 1) * PART),
      { contentType: 'application/octet-stream', upsert: false });
    if (error) throw error;
  }
  return sendPayload(conv, { t: 'media', path, key: enc.key, mime, size: bytes.length, name, parts, ...extra });
}

export async function downloadAttachment(path: string, key: string, parts = 1): Promise<Uint8Array> {
  const e = await crypto();
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < parts; i++) {
    const name = parts === 1 ? path : `${path}.part-${String(i + 1).padStart(5, '0')}`;
    const { data, error } = await supabase.storage.from('chat-media').download(name);
    if (error || !data) throw error ?? new Error('download failed');
    chunks.push(new Uint8Array(await data.arrayBuffer()));
  }
  const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let o = 0; for (const c of chunks) { all.set(c, o); o += c.length; }
  return e.decryptAttachment(all, key);
}

/** Forwarding re-encrypts media for the new conversation (storage is scoped per conversation). */
export async function forwardMessage(m: ChatMessage, toConv: string) {
  const p = m.payload;
  if (!p) return;
  if (p.t === 'text') return sendPayload(toConv, { t: 'text', text: p.text, forwarded: true });
  if (p.t === 'media') {
    const bytes = await downloadAttachment(p.path, p.key, p.parts ?? 1);
    return sendAttachment(toConv, bytes, p.mime, p.name ?? 'file', { width: p.width, height: p.height, durationMs: p.durationMs, voice: p.voice, caption: p.caption });
  }
}

export async function newCallKey() { return (await crypto()).generateCallKey(); }

export async function bytesToDataUrl(bytes: Uint8Array, mime: string) {
  await sodium.ready;
  return `data:${mime};base64,${sodium.to_base64(bytes, sodium.base64_variants.ORIGINAL)}`;
}

// ---------------------------------------------------------------- receiving

type KeyRow = { message_id: string; wrapper_device_id: string; wrapped: string; prekey_id: string | null; conversation_id: string };

async function openRows(rows: MessageRow[], depth = 0): Promise<ChatMessage[]> {
  const e = await crypto();
  const { s } = ready();
  const pairIds = rows.filter((r) => r.kind === 'e2e' && !r.deleted_at && r.sender_device_id !== s.device.deviceId).map((r) => r.id);
  const { data: keys } = pairIds.length
    ? await supabase.from('message_keys').select('message_id, wrapper_device_id, wrapped, prekey_id, conversation_id')
        .eq('device_id', s.device.deviceId).in('message_id', pairIds)
    : { data: [] as KeyRow[] };
  const keyMap = new Map((keys ?? []).map((k) => [k.message_id, k as KeyRow]));
  const senders = await fetchDevices([...new Set(rows.map((r) => r.sender_device_id).filter((x): x is string => !!x))]);
  const prekeySecret = await prekeyLookup();
  const out: ChatMessage[] = [];
  const acked: string[] = [];
  const newKeys: { conv: string; senderDevice: string; keyId: string }[] = [];

  // pairwise first (they may carry the sender keys the group messages below need)
  const ordered = [...rows].sort((a, b) => (a.kind === b.kind ? a.created_at.localeCompare(b.created_at) : a.kind === 'e2e' ? -1 : 1));
  for (const r of ordered) {
    const base: ChatMessage = { id: r.id, conversationId: r.conversation_id, senderId: r.sender_id, createdAt: r.created_at,
      error: undefined, pending: undefined };
    if (r.deleted_at) { out.push({ ...base, deleted: true }); continue; }
    if (r.kind === 'text' || r.kind === 'system') { out.push({ ...base, payload: { t: 'system', text: r.body ?? '' } }); continue; }
    if (r.sender_device_id === s.device.deviceId) continue; // my own sends are cached when sent
    const sender = r.sender_device_id ? senders.get(r.sender_device_id) : undefined;
    if (!sender || !r.sender_id) { out.push({ ...base, error: 'Perangkat pengirim tidak dikenal.' }); continue; }
    try {
      if (r.kind === 'e2e') {
        const k = keyMap.get(r.id);
        if (!k) continue; // not for this device, or already opened and cached
        const payload = e.decryptPairwise({ conversationId: r.conversation_id, messageId: r.id, senderUserId: r.sender_id,
          senderDevice: sender, ciphertext: r.ciphertext!, ephPk: r.eph_pk!, signature: r.signature!, wrapped: k.wrapped,
          prekeyId: k.prekey_id, me: s.device, prekeySecret, trust });
        acked.push(r.id);
        if (payload.t === 'skdm') {
          await store.set(inKey(sender.deviceId, payload.keyId), e.receiverFromDistribution(sender.deviceId, payload));
          newKeys.push({ conv: payload.conversationId, senderDevice: sender.deviceId, keyId: payload.keyId });
          continue;
        }
        if (payload.t === 'call_key') callKeys.set(payload.callId, payload.key);
        out.push({ ...base, payload });
      } else {
        const st = await store.get<ReceiverKeyState>(inKey(sender.deviceId, r.sk_key_id!));
        if (!st) { out.push({ ...base, error: 'Menunggu kunci dari pengirim…', pending: true }); continue; }
        const { payload, next } = e.groupDecrypt({ conversationId: r.conversation_id, messageId: r.id, senderUserId: r.sender_id,
          senderDevice: sender, envelope: { ciphertext: r.ciphertext!, signature: r.signature!, keyId: r.sk_key_id!,
            iteration: r.sk_iteration!, epoch: r.epoch ?? 0 }, state: st, trust });
        await store.set(inKey(sender.deviceId, r.sk_key_id!), next);
        out.push({ ...base, payload });
      }
    } catch (err) {
      const code = err instanceof E2EEError ? err.code : 'DECRYPT_FAILED';
      if (code === 'OLD_MESSAGE') continue; // already opened earlier: it is in the cache
      out.push({ ...base, error: code === 'IDENTITY_CHANGED' ? 'Kode keamanan pengirim berubah.' : code === 'NO_PREKEY'
        ? 'Kunci pesan ini sudah dihapus di perangkat ini.' : 'Pesan tidak bisa dibuka.' });
    }
  }
  // group messages that arrived before their sender key: open them now
  if (depth === 0) {
    for (const k of newKeys) {
      const { data } = await supabase.from('messages').select('*').eq('conversation_id', k.conv).eq('sender_device_id', k.senderDevice)
        .eq('sk_key_id', k.keyId).order('created_at').limit(500);
      if (data?.length) out.push(...await openRows(data as MessageRow[], 1));
    }
  }
  if (acked.length) {
    // the server forgets the wrapped keys: they can never be opened again, by anyone
    supabase.rpc('ack_message_keys', { p_device: s.device.deviceId, p_message_ids: acked }).then(() => {}, () => {});
  }
  return out;
}

/** Cached history + anything new on the server. */
export async function loadMessages(conv: string): Promise<ChatMessage[]> {
  const cached = await cachedMessages(conv);
  const since = cached.filter((m) => !m.pending && !m.error).at(-1)?.createdAt;
  let q = supabase.from('messages').select('*').eq('conversation_id', conv).order('created_at', { ascending: false }).limit(200);
  if (since) q = q.gt('created_at', new Date(new Date(since).getTime() - 60_000).toISOString());
  const { data, error } = await q;
  if (error) throw error;
  const known = new Set(cached.filter((m) => !m.pending && !m.error).map((m) => m.id));
  const fresh = await openRows(((data ?? []) as MessageRow[]).filter((r) => !known.has(r.id) || r.deleted_at));
  return fresh.length ? cacheApply(conv, fresh) : cached;
}

type Listener = (m: ChatMessage) => void;
const listeners = new Set<Listener>();
export function onIncoming(l: Listener) { listeners.add(l); return () => { listeners.delete(l); }; }

export function startReceiving(): () => void {
  const { s } = ready();
  const emit = async (rows: MessageRow[]) => {
    const ms = await openRows(rows);
    const byConv = new Map<string, ChatMessage[]>();
    for (const m of ms) byConv.set(m.conversationId, [...(byConv.get(m.conversationId) ?? []), m]);
    for (const [conv, list] of byConv) await cacheApply(conv, list.filter((m) => !m.pending));
    ms.forEach((m) => listeners.forEach((l) => l(m)));
  };
  const fetchRow = async (id: string) => {
    const { data } = await supabase.from('messages').select('*').eq('id', id).maybeSingle();
    if (data) await emit([data as MessageRow]);
  };
  const channel = supabase.channel(`device:${s.device.deviceId}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'message_keys', filter: `device_id=eq.${s.device.deviceId}` },
      (p) => { fetchRow((p.new as { message_id: string }).message_id); })
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: 'kind=eq.group' },
      (p) => { emit([p.new as MessageRow]); })
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'messages' }, (p) => {
      const r = p.new as MessageRow;
      if (!r.deleted_at) return;
      const m: ChatMessage = { id: r.id, conversationId: r.conversation_id, senderId: r.sender_id, createdAt: r.created_at, deleted: true };
      cacheApply(r.conversation_id, [m]).then(() => listeners.forEach((l) => l(m)));
    })
    .subscribe();
  // prekey rotation + presence heartbeat
  const beat = setInterval(() => {
    ensurePrekey().catch(() => {});
    supabase.from('profiles').update({ last_seen_at: new Date().toISOString() }).eq('id', s.device.userId).then(() => {}, () => {});
  }, 60_000);
  supabase.from('profiles').update({ last_seen_at: new Date().toISOString() }).eq('id', s.device.userId).then(() => {}, () => {});
  return () => { clearInterval(beat); supabase.removeChannel(channel); };
}

// ---------------------------------------------------------------- typing & receipts

export function typingChannel(conv: string, onTyping: (userId: string) => void) {
  const ch = supabase.channel(`typing:${conv}`, { config: { private: true, broadcast: { self: false } } })
    .on('broadcast', { event: 'typing' }, (msg) => { const u = (msg.payload as { userId?: string })?.userId; if (u) onTyping(u); })
    .subscribe();
  let last = 0;
  return {
    typing() {
      if (Date.now() - last < 2500 || !userId) return;
      last = Date.now();
      ch.send({ type: 'broadcast', event: 'typing', payload: { userId } }).catch(() => {});
    },
    close() { supabase.removeChannel(ch); },
  };
}

export async function receipts(conv: string) {
  const { data } = await supabase.rpc('conversation_receipts', { p_conversation: conv });
  return (data ?? []) as { user_id: string; delivered_at: string | null; read_at: string | null }[];
}

// ---------------------------------------------------------------- QR linking + history bundle

export async function startLink(deviceName = defaultDeviceName()) {
  const e = await crypto();
  if (!userId) throw new Error('not signed in');
  const uid = userId;
  const device = e.generateDeviceKeys(uid, uuid());
  const requestId = uuid();
  const link = e.createLinkRequest(device, requestId);
  const { error } = await supabase.from('device_link_requests').insert({ id: requestId, eph_pk: link.ephPk, device_id: device.deviceId,
    device_name: deviceName, platform, box_pk: device.boxPk, sign_pk: device.signPk });
  if (error) throw error;
  let cancelled = false;
  const wait = (async () => {
    const deadline = Date.now() + 10 * 60_000;
    while (!cancelled && Date.now() < deadline) {
      await new Promise((r) => setTimeout(r, 2000));
      const { data: req } = await supabase.from('device_link_requests').select('status, sealed_master, history_path, history_key_sealed')
        .eq('id', requestId).maybeSingle();
      if (!req) continue;
      if (req.status === 'rejected') throw new Error('Permintaan ditolak di perangkat lain.');
      if (req.status !== 'approved' || !req.sealed_master) continue;
      const { data: identity } = await supabase.from('user_identities').select('master_sign_pk, version').eq('user_id', uid).single();
      if (!identity) throw new Error('Identitas tidak ditemukan.');
      const master = e.completeLink({ sealedMaster: req.sealed_master, ephPk: link.ephPk, ephSk: link.ephSk, expectedMasterPk: identity.master_sign_pk });
      const record = (await fetchDevices([device.deviceId])).get(device.deviceId);
      if (!record || !e.certValid(record)) throw new Error('Sertifikat perangkat tidak valid.');
      trust.set(uid, { masterSignPk: master.publicKey, identityVersion: identity.version });
      await saveSecrets({ device, master, identityVersion: identity.version });
      await ensurePrekey(true);
      if (req.history_path && req.history_key_sealed) {
        try {
          const { data: blob } = await supabase.storage.from('device-sync').download(req.history_path);
          if (blob) {
            const bundle = e.openHistory(new Uint8Array(await blob.arrayBuffer()), req.history_key_sealed, link.ephPk, link.ephSk) as Record<string, ChatMessage[]>;
            for (const [conv, list] of Object.entries(bundle)) await store.set(cacheKey(conv), list);
          }
          await supabase.storage.from('device-sync').remove([req.history_path]);
        } catch { /* history is a convenience; the device works without it */ }
      }
      await supabase.from('device_link_requests').delete().eq('id', requestId);
      return;
    }
    if (!cancelled) throw new Error('Kode kedaluwarsa. Buat kode baru.');
  })();
  return { qrText: link.qrText, wait, cancel: () => { cancelled = true; } };
}

export async function approveLink(qrText: string): Promise<{ deviceName: string; synced: number }> {
  const e = await crypto();
  const { uid, s } = ready();
  if (!s.master) throw new Error('Perangkat ini tidak memegang kunci utama, pakai perangkat lain.');
  const q = e.parseLinkQr(qrText.trim());
  const { data: req, error } = await supabase.from('device_link_requests').select('*').eq('id', q.r).maybeSingle();
  if (error || !req) throw new Error('Kode tidak ditemukan atau sudah kedaluwarsa.');
  if (req.status !== 'pending') throw new Error('Kode ini sudah dipakai.');
  const { cert, sealedMaster } = e.approveLink({ qrText: qrText.trim(),
    request: { id: req.id, ephPk: req.eph_pk, deviceId: req.device_id, boxPk: req.box_pk, signPk: req.sign_pk },
    master: s.master, userId: uid, identityVersion: s.identityVersion });
  const { error: devErr } = await supabase.from('devices').insert({ id: req.device_id, user_id: uid, name: req.device_name,
    platform: req.platform, box_pk: req.box_pk, sign_pk: req.sign_pk, cert, identity_version: s.identityVersion });
  if (devErr) throw devErr;

  // history: the last 500 messages of every conversation cached here, encrypted to the new device
  let synced = 0, historyPath: string | null = null, historyKey: string | null = null;
  try {
    const { data: convs } = await supabase.from('conversation_members').select('conversation_id').eq('user_id', uid);
    const bundle: Record<string, ChatMessage[]> = {};
    for (const c of convs ?? []) {
      const list = (await cachedMessages(c.conversation_id)).slice(-500);
      if (list.length) { bundle[c.conversation_id] = list; synced += list.length; }
    }
    if (synced) {
      const sealed = e.sealHistory(bundle, req.eph_pk);
      historyPath = `${uid}/${req.id}`;
      const { error: upErr } = await supabase.storage.from('device-sync').upload(historyPath, sealed.data, { contentType: 'application/octet-stream', upsert: true });
      if (upErr) { historyPath = null; synced = 0; } else historyKey = sealed.sealedKey;
    }
  } catch { synced = 0; }
  await supabase.from('device_link_requests').update({ status: 'approved', sealed_master: sealedMaster, approved_by: s.device.deviceId,
    history_path: historyPath, history_key_sealed: historyKey }).eq('id', req.id);
  return { deviceName: req.device_name, synced };
}

/** Disappearing messages: drop cached copies older than the cutoff. */
export async function pruneOlderThan(conv: string, cutoffIso: string) {
  await store.update<ChatMessage[]>(cacheKey(conv), (cur) => (cur ?? []).filter((m) => m.createdAt >= cutoffIso));
}
