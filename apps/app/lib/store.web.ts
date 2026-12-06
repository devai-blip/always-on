// Encrypted local storage (web): IndexedDB, each value sealed with XSalsa20-Poly1305.
import { makeStore, type RawBackend } from './storeCore';

let dbp: Promise<IDBDatabase> | null = null;
function db() {
  dbp ??= new Promise((resolve, reject) => {
    const r = indexedDB.open('always-on', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('kv');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbp;
}
function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then((d) => new Promise<T>((resolve, reject) => {
    const req = fn(d.transaction('kv', mode).objectStore('kv'));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  }));
}

const raw: RawBackend = {
  get: (k) => tx('readonly', (s) => s.get(k)).then((v) => (typeof v === 'string' ? v : null)),
  set: (k, v) => tx('readwrite', (s) => s.put(v, k)).then(() => undefined),
  remove: (k) => tx('readwrite', (s) => s.delete(k)).then(() => undefined),
};

export const store = makeStore(raw);
