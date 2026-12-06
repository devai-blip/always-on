/** Decrypted attachment bytes to a URL the browser can show or download. */
export async function toObjectUrl(bytes: Uint8Array, mime: string, _name = 'file'): Promise<string> {
  return URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
}
export function saveBytes(bytes: Uint8Array, mime: string, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
export async function readBytes(uri: string): Promise<Uint8Array> {
  return new Uint8Array(await (await fetch(uri)).arrayBuffer());
}
