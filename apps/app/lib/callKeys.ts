// Call media keys arrive inside E2E chat messages and stay in memory only
// (never in URLs, logs or storage).
type Listener = (callId: string) => void;
const keys = new Map<string, string>();
const listeners = new Set<Listener>();

export const callKeys = {
  set(callId: string, key: string) {
    keys.set(callId, key);
    listeners.forEach((l) => l(callId));
  },
  get: (callId: string) => keys.get(callId),
  forget: (callId: string) => { keys.delete(callId); },
  subscribe(l: Listener) { listeners.add(l); return () => { listeners.delete(l); }; },
};
