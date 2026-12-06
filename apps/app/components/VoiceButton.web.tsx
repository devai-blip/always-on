import { useRef, useState } from 'react';
import { Pressable, Text } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useColors } from '@/lib/theme';
import { useT } from '@/lib/i18n';

/** Hold to record a voice note (MediaRecorder); releases into onDone(bytes, mime, ms). */
export function VoiceButton({ onDone }: { onDone: (bytes: Uint8Array, mime: string, ms: number) => void }) {
  const c = useColors();
  const t = useT();
  const rec = useRef<MediaRecorder | null>(null);
  const [on, setOn] = useState(false);
  const start = async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/mp4';
    const r = new MediaRecorder(stream, { mimeType: mime });
    const chunks: Blob[] = [];
    const t0 = Date.now();
    r.ondataavailable = (e) => chunks.push(e.data);
    r.onstop = async () => {
      stream.getTracks().forEach((tr) => tr.stop());
      const ms = Date.now() - t0;
      if (ms < 600) return;
      onDone(new Uint8Array(await new Blob(chunks, { type: mime }).arrayBuffer()), mime.split(';')[0], ms);
    };
    r.start();
    rec.current = r;
    setOn(true);
  };
  const stop = () => { rec.current?.stop(); rec.current = null; setOn(false); };
  return (
    <Pressable onPressIn={start} onPressOut={stop} accessibilityLabel={t('chat.voice')} style={{ height: 44, justifyContent: 'center', flexDirection: 'row', alignItems: 'center' }}>
      <Ionicons name={on ? 'radio-button-on' : 'mic'} size={24} color={on ? c.live : c.textMuted} />
      {on ? <Text style={{ color: c.live, marginLeft: 4 }}>{t('chat.recording')}</Text> : null}
    </Pressable>
  );
}
