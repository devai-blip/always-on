// Encrypted local storage (Android/iOS): files in the app's document folder, each value
// sealed with XSalsa20-Poly1305 under a key kept in the OS keystore.
import { Directory, File, Paths } from 'expo-file-system';
import { makeStore, type RawBackend } from './storeCore';

const dir = new Directory(Paths.document, 'ao-store');
const file = (k: string) => new File(dir, encodeURIComponent(k).replace(/%/g, '_') + '.bin');

const raw: RawBackend = {
  async get(k) { const f = file(k); return f.exists ? await f.text() : null; },
  async set(k, v) { if (!dir.exists) dir.create({ intermediates: true }); const f = file(k); if (!f.exists) f.create(); f.write(v); },
  async remove(k) { const f = file(k); if (f.exists) f.delete(); },
};

export const store = makeStore(raw);
