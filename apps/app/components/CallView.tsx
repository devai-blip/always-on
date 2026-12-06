// Android / iOS (LiveKit React Native SDK). Needs a development build, not Expo Go.
import { useEffect } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Track, type Room, type RoomOptions } from 'livekit-client';
import {
  AudioSession, LiveKitRoom, VideoTrack, isTrackReference, useConnectionState, useLocalParticipant,
  useRNE2EEManager, useRoomContext, useTracks,
} from '@livekit/react-native';
import { Button } from './ui';
import { color, radius, space } from '@/lib/theme';
import type { CallViewProps } from './callTypes';

type E2eeRoom = Room & { setE2EEEnabled(enabled: boolean): Promise<void> };

export function CallView(props: CallViewProps) {
  useEffect(() => {
    AudioSession.startAudioSession();
    return () => { AudioSession.stopAudioSession(); };
  }, []);
  return props.e2eeKey ? <EncryptedRoom {...props} e2eeKey={props.e2eeKey} /> : <NativeRoom {...props} />;
}

function EncryptedRoom(props: CallViewProps & { e2eeKey: string }) {
  // shared key as a string: same PBKDF2 derivation as the web client
  const { e2eeManager } = useRNE2EEManager({ sharedKey: props.e2eeKey });
  return <NativeRoom {...props} options={{ encryption: { e2eeManager } }} />;
}

function NativeRoom({ serverUrl, token, e2eeKey, mode, video, onLeave, options }: CallViewProps & { options?: RoomOptions }) {
  const publishing = mode !== 'viewer';
  return (
    <LiveKitRoom
      serverUrl={serverUrl}
      token={token}
      connect
      options={{ adaptiveStream: { pixelDensity: 'screen' }, dynacast: true, ...options }}
      audio={publishing}
      video={publishing && video}
      onDisconnected={onLeave}
    >
      {e2eeKey ? <EnableE2EE /> : null}
      <Stage encrypted={!!e2eeKey} />
      <Controls mode={mode} video={video} onLeave={onLeave} />
    </LiveKitRoom>
  );
}

function EnableE2EE() {
  const room = useRoomContext() as E2eeRoom;
  const state = useConnectionState();
  useEffect(() => {
    if (state === 'connected' && !room.isE2EEEnabled) room.setE2EEEnabled(true).catch(() => {});
  }, [state, room]);
  return null;
}

function Stage({ encrypted }: { encrypted: boolean }) {
  const state = useConnectionState();
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }]);
  return (
    <View style={styles.stage}>
      <Text style={styles.notice}>
        {state === 'connected' ? (encrypted ? 'Terenkripsi end-to-end' : 'Terhubung') : 'Menghubungkan…'}
      </Text>
      <View style={styles.grid}>
        {tracks.map((t) => (
          <View key={`${t.participant.identity}-${t.source}`} style={styles.tile}>
            {isTrackReference(t) ? (
              <VideoTrack trackRef={t} style={StyleSheet.absoluteFill} objectFit="cover" />
            ) : (
              <Text style={styles.name}>{t.participant.name || 'Peserta'}</Text>
            )}
          </View>
        ))}
      </View>
    </View>
  );
}

function Controls({ mode, video, onLeave }: { mode: CallViewProps['mode']; video: boolean; onLeave: () => void }) {
  const room = useRoomContext();
  const { localParticipant, isMicrophoneEnabled, isCameraEnabled } = useLocalParticipant();
  return (
    <View style={styles.controls}>
      {mode !== 'viewer' ? (
        <>
          <Button variant="secondary" title={isMicrophoneEnabled ? 'Bisukan' : 'Mik'}
            onPress={() => localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled)} />
          {video ? (
            <Button variant="secondary" title={isCameraEnabled ? 'Kamera mati' : 'Kamera'}
              onPress={() => localParticipant.setCameraEnabled(!isCameraEnabled)} />
          ) : null}
        </>
      ) : null}
      <Button variant="danger" title={mode === 'host' ? 'Akhiri live' : 'Keluar'} onPress={() => { room.disconnect(); onLeave(); }} />
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, padding: space.md, gap: space.sm },
  grid: { flex: 1, gap: space.sm },
  tile: {
    flex: 1, minHeight: 160, borderRadius: radius.lg, overflow: 'hidden',
    backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center',
  },
  name: { color: color.text, fontSize: 18 },
  notice: { color: color.textMuted, textAlign: 'center' },
  controls: { flexDirection: 'row', gap: space.sm, justifyContent: 'center', padding: space.md },
});
