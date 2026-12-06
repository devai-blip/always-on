import { View, type StyleProp, type ViewStyle } from 'react-native';
import { RTCView } from '@livekit/react-native-webrtc';

export function MediaView({ stream, mirror, style, cover = true }: { stream: MediaStream | null; mirror?: boolean; muted?: boolean; style?: StyleProp<ViewStyle>; cover?: boolean }) {
  const url = (stream as unknown as { toURL?: () => string } | null)?.toURL?.();
  return (
    <View style={[{ backgroundColor: '#000', overflow: 'hidden' }, style]}>
      {url ? <RTCView streamURL={url} mirror={mirror} objectFit={cover ? 'cover' : 'contain'} style={{ flex: 1 }} /> : null}
    </View>
  );
}
