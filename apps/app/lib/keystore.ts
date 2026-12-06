// Native: device secrets live in the OS keychain / keystore (expo-secure-store).
import * as SecureStore from 'expo-secure-store';

const opts: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const k = (key: string) => `ao.${key}`.replace(/[^A-Za-z0-9._-]/g, '_');

export const keystore = {
  get: (key: string) => SecureStore.getItemAsync(k(key), opts),
  set: (key: string, value: string) => SecureStore.setItemAsync(k(key), value, opts),
  remove: (key: string) => SecureStore.deleteItemAsync(k(key), opts),
};
