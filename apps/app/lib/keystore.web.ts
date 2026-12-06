// Web: browsers have no hardware keystore. Keys live in this browser profile's
// localStorage; anyone with access to the unlocked browser profile can read them.
// Link a web session only on your own computer, and revoke it from your phone when done.
const k = (key: string) => `ao.${key}`;

export const keystore = {
  get: async (key: string) => globalThis.localStorage?.getItem(k(key)) ?? null,
  set: async (key: string, value: string) => { globalThis.localStorage?.setItem(k(key), value); },
  remove: async (key: string) => { globalThis.localStorage?.removeItem(k(key)); },
};
