import sodium from 'react-native-libsodium';
import { keystore } from './keystore';
import { utf8Decode, utf8Encode } from '@always-on/e2ee';

export interface RawBackend {
  get(k: string): Promise<string | null>;
  set(k: string, v: string): Promise<void>;
  remove(k: string): Promise<void>;
}

/** JSON values, encrypted at rest; writes to the same key are serialised. */
export function makeStore(raw: RawBackend) {
  let keyP: Promise<Uint8Array> | null = null;
  const key = () => (keyP ??= (async () => {
    await sodium.ready;
    let k = await keystore.get('store.key');
    if (!k) {
      k = sodium.to_base64(sodium.crypto_secretbox_keygen());
      await keystore.set('store.key', k);
    }
    return sodium.from_base64(k);
  })());
  const chains = new Map<string, Promise<unknown>>();
  const serial = <T>(k: string, fn: () => Promise<T>): Promise<T> => {
    const next = (chains.get(k) ?? Promise.resolve()).then(fn, fn);
    chains.set(k, next.catch(() => undefined));
    return next;
  };

  async function get<T>(k: string): Promise<T | undefined> {
    const v = await raw.get(k);
    if (!v) return undefined;
    try {
      const b = sodium.from_base64(v);
      const n = b.subarray(0, 24);
      const json = sodium.crypto_secretbox_open_easy(b.subarray(24), n, await key());
      return JSON.parse(utf8Decode(json)) as T;
    } catch { return undefined; }
  }
  async function set(k: string, value: unknown) {
    const n = sodium.randombytes_buf(24);
    const ct = sodium.crypto_secretbox_easy(utf8Encode(JSON.stringify(value)), n, await key());
    const out = new Uint8Array(24 + ct.length);
    out.set(n); out.set(ct, 24);
    await raw.set(k, sodium.to_base64(out));
  }
  return {
    get,
    set: (k: string, v: unknown) => serial(k, () => set(k, v)),
    remove: (k: string) => serial(k, () => raw.remove(k)),
    /** Read-modify-write without lost updates. */
    update: <T>(k: string, fn: (cur: T | undefined) => T) => serial(k, async () => { const nv = fn(await get<T>(k)); await set(k, nv); return nv; }),
  };
}
