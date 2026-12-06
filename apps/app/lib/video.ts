// Video upload: split into ≤45 MB parts (free plan limit is 50 MB per file), each part
// resumable; the worker joins the parts, applies edits and transcodes.
import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import { File as FsFile } from 'expo-file-system';
import { Upload } from 'tus-js-client';
import { supabase } from './supabase';
import { SUPABASE_URL } from './config';
import type { Media } from './types';

export type PickedVideo = ImagePicker.ImagePickerAsset;
export interface VideoEdit {
  trimStartMs?: number; trimEndMs?: number; muted?: boolean; posterMs?: number;
  texts?: { text: string; x?: number; y?: number; size?: number; color?: string; box?: boolean }[];
}

export async function pickVideo(): Promise<PickedVideo | null> {
  const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['videos'], quality: 1, allowsEditing: false });
  return res.canceled ? null : res.assets[0];
}

const PART = 45 * 1024 * 1024;
const partName = (source: string, parts: number, i: number) => (parts <= 1 ? source : `${source}.part-${String(i).padStart(5, '0')}`);

export interface UploadHandle { media: Media; done: Promise<Media>; pause: () => void; resume: () => void }

export async function uploadVideo(asset: PickedVideo, purpose: Media['purpose'], edit: VideoEdit,
  onProgress: (fraction: number) => void): Promise<UploadHandle> {
  const mime = asset.mimeType ?? 'video/mp4';
  const size = asset.fileSize ?? asset.file?.size ?? 0;
  const parts = Math.max(1, Math.ceil(size / PART));
  const { data: media, error } = await supabase.rpc('create_video_upload', {
    p_size_bytes: size || 1, p_mime: mime, p_purpose: purpose, p_parts: parts, p_edit: edit,
  });
  if (error) throw error;
  const m = media as Media;
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('not signed in');

  let paused = false;
  let current: Upload | null = null;
  let resumeWaiter: (() => void) | null = null;
  const sentBefore: number[] = new Array(parts).fill(0);
  const report = () => onProgress(size ? sentBefore.reduce((a, b) => a + b, 0) / size : 0);

  const uploadPartTus = (i: number, blob: Blob | { uri: string; name: string; type: string }) => new Promise<void>((resolve, reject) => {
    const up = new Upload(blob as File, {
      endpoint: `${SUPABASE_URL}/storage/v1/upload/resumable`,
      retryDelays: [0, 1000, 3000, 5000, 10000, 20000],
      chunkSize: 6 * 1024 * 1024,
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      headers: { authorization: `Bearer ${session.access_token}`, 'x-upsert': 'true' },
      metadata: { bucketName: 'video-src', objectName: partName(m.source_path!, parts, i + 1), contentType: mime, cacheControl: '3600' },
      onProgress: (sent) => { sentBefore[i] = sent; report(); },
      onError: reject,
      onSuccess: () => resolve(),
    });
    current = up;
    up.findPreviousUploads().then((prev) => { if (prev.length) up.resumeFromPreviousUpload(prev[0]); up.start(); });
  });

  const readNativePart = async (i: number): Promise<Uint8Array> => {
    const f = new FsFile(asset.uri);
    const h = f.open();
    try { h.offset = i * PART; return await h.readBytes(Math.min(PART, size - i * PART)); } finally { h.close(); }
  };

  const done = (async () => {
    for (let i = 0; i < parts; i++) {
      while (paused) await new Promise<void>((r) => { resumeWaiter = r; });
      if (Platform.OS === 'web') {
        const file = asset.file!;
        await uploadPartTus(i, parts === 1 ? file : file.slice(i * PART, Math.min(size, (i + 1) * PART), mime));
      } else if (parts === 1) {
        await uploadPartTus(i, { uri: asset.uri, name: asset.fileName ?? 'video.mp4', type: mime });
      } else {
        const bytes = await readNativePart(i);
        for (let attempt = 1; ; attempt++) {
          const { error: e } = await supabase.storage.from('video-src').upload(partName(m.source_path!, parts, i + 1), bytes, { contentType: mime, upsert: true });
          if (!e) break;
          if (attempt >= 5) throw e;
          await new Promise((r) => setTimeout(r, 2000 * attempt));
        }
        sentBefore[i] = bytes.length; report();
      }
      sentBefore[i] = Math.min(PART, size - i * PART); report();
    }
    const { data: queued, error: fErr } = await supabase.rpc('finish_video_upload', { p_media_id: m.id });
    if (fErr) throw fErr;
    return queued as Media;
  })();
  return {
    media: m, done,
    pause: () => { paused = true; (current as Upload | null)?.abort(); },
    resume: () => { paused = false; (current as Upload | null)?.start(); resumeWaiter?.(); resumeWaiter = null; },
  };
}

export function watchMedia(mediaId: string, onChange: (m: Media) => void): () => void {
  const channel = supabase.channel(`media:${mediaId}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'media', filter: `id=eq.${mediaId}` }, (p) => onChange(p.new as Media))
    .subscribe();
  return () => { supabase.removeChannel(channel); };
}
