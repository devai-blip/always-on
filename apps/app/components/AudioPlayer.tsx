import { Pressable, Text } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { useColors } from '@/lib/theme';

export function AudioPlayer({ src, durationMs }: { src: string; durationMs?: number }) {
  const c = useColors();
  const player = useAudioPlayer(src);
  const st = useAudioPlayerStatus(player);
  const sec = Math.round((st.playing ? st.currentTime * 1000 : durationMs ?? st.duration * 1000) / 1000);
  return (
    <Pressable onPress={() => (st.playing ? player.pause() : (st.didJustFinish && player.seekTo(0), player.play()))}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 8, width: 200, height: 40 }} accessibilityLabel="Putar pesan suara">
      <Ionicons name={st.playing ? 'pause' : 'play'} size={24} color={c.text} />
      <Text style={{ color: c.text }}>{Math.floor(sec / 60)}:{String(sec % 60).padStart(2, '0')}</Text>
    </Pressable>
  );
}
