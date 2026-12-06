import * as ImagePicker from 'expo-image-picker';
import { supabase } from './supabase';
import { uuid } from './e2ee';

export type Picked = ImagePicker.ImagePickerAsset;

export async function pickImages(multiple = false, crop = false): Promise<Picked[]> {
  const res = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'], allowsMultipleSelection: multiple, selectionLimit: multiple ? 20 : 1,
    allowsEditing: crop && !multiple, aspect: crop ? [1, 1] : undefined, quality: 0.85,
  });
  return res.canceled ? [] : res.assets;
}

/** Upload to the public `images` bucket under my folder. Returns the storage path. */
export async function uploadImage(a: Picked): Promise<{ path: string; width: number; height: number }> {
  const { data: u } = await supabase.auth.getUser();
  const mime = a.mimeType ?? 'image/jpeg';
  const ext = mime.split('/')[1]?.replace('jpeg', 'jpg') ?? 'jpg';
  const path = `${u.user!.id}/${uuid()}.${ext}`;
  const bytes = new Uint8Array(await (await fetch(a.uri)).arrayBuffer());
  const { error } = await supabase.storage.from('images').upload(path, bytes, { contentType: mime, upsert: false, cacheControl: '31536000' });
  if (error) throw error;
  return { path, width: a.width, height: a.height };
}
