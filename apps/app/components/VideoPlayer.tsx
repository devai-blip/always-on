// Android / iOS: expo-video plays HLS natively (ExoPlayer / AVPlayer) with adaptive quality.
import { useEffect } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useVideoPlayer, VideoView } from 'expo-video';

export interface VideoPlayerProps {
  src: string; poster?: string; autoPlay?: boolean; loop?: boolean; muted?: boolean; style?: StyleProp<ViewStyle>;
  contentFit?: 'contain' | 'cover'; startAtMs?: number; onProgress?: (positionMs: number, durationMs: number) => void; controls?: boolean;
}

export function VideoPlayer({ src, autoPlay = false, loop = false, muted = false, style, contentFit = 'contain', startAtMs, onProgress, controls = true }: VideoPlayerProps) {
  const player = useVideoPlayer({ uri: src, contentType: 'hls' }, (p) => {
    p.loop = loop;
    p.muted = muted;
    p.timeUpdateEventInterval = 5;
    if (startAtMs) p.currentTime = startAtMs / 1000;
    if (autoPlay) p.play();
  });
  useEffect(() => {
    if (!onProgress) return;
    const sub = player.addListener('timeUpdate', (e) => onProgress(e.currentTime * 1000, player.duration * 1000));
    return () => sub.remove();
  }, [player, onProgress]);
  useEffect(() => { player.muted = muted; }, [muted, player]);
  return (
    <View style={[{ backgroundColor: '#000', overflow: 'hidden' }, style]}>
      <VideoView player={player} style={StyleSheet.absoluteFill} contentFit={contentFit} nativeControls={controls} allowsPictureInPicture />
    </View>
  );
}
