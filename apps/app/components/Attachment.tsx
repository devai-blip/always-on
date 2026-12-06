import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Pressable, Text, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { downloadAttachment } from '@/lib/e2ee';
import { saveBytes, toObjectUrl } from '@/lib/blob';
import { radius, space, useColors } from '@/lib/theme';
import { useT } from '@/lib/i18n';
import type { Payload } from '@always-on/e2ee';
import { VideoPlayer } from './VideoPlayer';
import { AudioPlayer } from './AudioPlayer';

type MediaPayload = Extract<Payload, { t: 'media' }>;
const cache = new Map<string, string>();

/** Downloads the encrypted parts, decrypts on the device, and shows the photo, video, voice note or file. */
export function Attachment({ p }: { p: MediaPayload }) {
  const c = useColors();
  const t = useT();
  const [url, setUrl] = useState<string | null>(cache.get(p.path) ?? null);
  const [err, setErr] = useState(false);
  const isFile = !p.mime.startsWith('image/') && !p.mime.startsWith('video/') && !p.mime.startsWith('audio/');
  const auto = !isFile && p.size < 25 * 1024 * 1024;
  const load = async () => {
    try {
      const bytes = await downloadAttachment(p.path, p.key, p.parts ?? 1);
      if (isFile) { saveBytes(bytes, p.mime, p.name ?? 'file'); return; }
      const u = await toObjectUrl(bytes, p.mime, p.name);
      cache.set(p.path, u);
      setUrl(u);
    } catch { setErr(true); }
  };
  useEffect(() => { if (!url && auto) load(); }, [p.path]);
  const ratio = p.width && p.height ? p.width / p.height : 4 / 3;
  if (err) return <Text style={{ color: c.danger }}>{t('common.error')}</Text>;
  if (isFile) {
    return (
      <Pressable onPress={load} style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.sm, backgroundColor: c.surfaceRaised, borderRadius: radius.md }}>
        <Ionicons name="document-outline" size={28} color={c.text} />
        <View style={{ flexShrink: 1 }}>
          <Text style={{ color: c.text, fontWeight: '600' }} numberOfLines={1}>{p.name ?? 'file'}</Text>
          <Text style={{ color: c.textMuted, fontSize: 12 }}>{(p.size / 1024 / 1024).toFixed(1)} MB · {t('chat.file')}</Text>
        </View>
        <Ionicons name="download-outline" size={22} color={c.textMuted} />
      </Pressable>
    );
  }
  if (!url) {
    return (
      <Pressable onPress={load} style={{ width: 240, aspectRatio: p.mime.startsWith('audio/') ? 5 : ratio, borderRadius: radius.md, backgroundColor: c.surfaceRaised,
        alignItems: 'center', justifyContent: 'center' }}>
        {auto ? <ActivityIndicator color={c.accent} /> : <Ionicons name="download-outline" size={28} color={c.text} />}
      </Pressable>
    );
  }
  if (p.mime.startsWith('image/')) return <Image source={{ uri: url }} style={{ width: 240, aspectRatio: ratio, borderRadius: radius.md }} resizeMode="cover" accessibilityLabel={p.caption ?? p.name ?? 'foto'} />;
  if (p.mime.startsWith('video/')) return <VideoPlayer src={url} style={{ width: 260, aspectRatio: ratio, borderRadius: radius.md }} />;
  return <AudioPlayer src={url} durationMs={p.durationMs} />;
}
