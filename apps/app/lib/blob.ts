import { File, Paths } from 'expo-file-system';
import { Linking } from 'react-native';

/** Decrypted attachment bytes to a file in the app cache (deleted by the OS when space is low). */
export async function toObjectUrl(bytes: Uint8Array, _mime: string, name = 'file'): Promise<string> {
  const f = new File(Paths.cache, `${Date.now()}-${name.replace(/[^\w.-]/g, '_')}`);
  f.create();
  f.write(bytes);
  return f.uri;
}
export async function saveBytes(bytes: Uint8Array, mime: string, name: string) {
  Linking.openURL(await toObjectUrl(bytes, mime, name));
}
export async function readBytes(uri: string): Promise<Uint8Array> {
  return new File(uri).bytes();
}
