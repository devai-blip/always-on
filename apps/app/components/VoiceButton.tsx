import { useState } from 'react';
import { Pressable, Text } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { AudioModule, RecordingPresets, useAudioRecorder } from 'expo-audio';
import { useColors } from '@/lib/theme';
import { useT } from '@/lib/i18n';

export function VoiceButton({ onDone }: { onDone: (bytes: Uint8Array, mime: string, ms: number) => void }) {
  const c = useColors();
  const t = useT();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [on, setOn] = useState(false);
  const [t0, setT0] = useState(0);
  const start = async () => {
    const perm = await AudioModule.requestRecordingPermissionsAsync();
    if (!perm.granted) return;
    await recorder.prepareToRecordAsync();
    recorder.record();
    setT0(Date.now());
    setOn(true);
  };
  const stop = async () => {
    if (!on) return;
    setOn(false);
    await recorder.stop();
    const ms = Date.now() - t0;
    if (!recorder.uri || ms < 600) return;
    const bytes = new Uint8Array(await (await fetch(recorder.uri)).arrayBuffer());
    onDone(bytes, 'audio/mp4', ms);
  };
  return (
    <Pressable onPressIn={start} onPressOut={stop} accessibilityLabel={t('chat.voice')} style={{ height: 44, justifyContent: 'center', flexDirection: 'row', alignItems: 'center' }}>
      <Ionicons name={on ? 'radio-button-on' : 'mic'} size={24} color={on ? c.live : c.textMuted} />
      {on ? <Text style={{ color: c.live, marginLeft: 4 }}>{t('chat.recording')}</Text> : null}
    </Pressable>
  );
}
