import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { ExternalE2EEKeyProvider, Room, Track } from 'livekit-client';
import {
  LiveKitRoom, RoomAudioRenderer, VideoTrack, isTrackReference, useConnectionState, useLocalParticipant,
  useRoomContext, useTracks,
} from '@livekit/components-react';
import { Button } from './ui';
import { color, radius, space } from '@/lib/theme';
import type { CallViewProps } from './callTypes';
import { BASE_PATH } from '@/lib/config';

type E2eeRoom = Room & { setE2EEEnabled(enabled: boolean): Promise<void> };

export function CallView({ serverUrl, token, e2eeKey, mode, video, onLeave }: CallViewProps) {
  const { room, keyProvider } = useMemo(() => {
    if (!e2eeKey) return { room: new Room({ adaptiveStream: true, dynacast: true }), keyProvider: null };
    const kp = new ExternalE2EEKeyProvider();
    // the worker file is copied from livekit-client into /public (see README)
    const worker = new Worker(`${BASE_PATH}/livekit-e2ee-worker.js`);
    return { room: new Room({ adaptiveStream: true, dynacast: true, encryption: { keyProvider: kp, worker } }), keyProvider: kp };
  }, [e2eeKey]);
  const [ready, setReady] = useState(!e2eeKey);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!e2eeKey || !keyProvider) return;
    // key as a string: PBKDF2 on every LiveKit SDK, so web and phones derive the same media key
    keyProvider.setKey(e2eeKey)
      .then(() => (room as E2eeRoom).setE2EEEnabled(true))
      .then(() => setReady(true))
      .catch((e: Error) => setError(`Enkripsi tidak tersedia di browser ini: ${e.message}`));
  }, [e2eeKey, keyProvider, room]);

  useEffect(() => () => { room.disconnect(); }, [room]);

  if (error) return <Text style={styles.notice}>{error}</Text>;
  const publishing = mode !== 'viewer';
  return (
    <LiveKitRoom
      room={room}
      serverUrl={serverUrl}
      token={token}
      connect={ready}
      audio={publishing}
      video={publishing && video}
      onDisconnected={onLeave}
      onError={(e) => setError(e.message)}
      style={{ display: 'flex', flexDirection: 'column', flex: 1, height: '100%' }}
    >
      <Stage encrypted={!!e2eeKey} />
      <RoomAudioRenderer />
      <Controls mode={mode} video={video} onLeave={onLeave} />
    </LiveKitRoom>
  );
}

function Stage({ encrypted }: { encrypted: boolean }) {
  const state = useConnectionState();
  const tracks = useTracks([{ source: Track.Source.Camera, withPlaceholder: true }, { source: Track.Source.ScreenShare, withPlaceholder: false }]);
  return (
    <View style={styles.stage}>
      <Text style={styles.notice}>
        {state === 'connected' ? (encrypted ? 'Terenkripsi end-to-end' : 'Terhubung') : 'Menghubungkan…'}
      </Text>
      <View style={styles.grid}>
        {tracks.map((t) => (
          <View key={`${t.participant.identity}-${t.source}`} style={styles.tile}>
            {isTrackReference(t) ? (
              <VideoTrack trackRef={t} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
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
          <Button variant="secondary" title={isMicrophoneEnabled ? 'Bisukan' : 'Nyalakan mik'}
            onPress={() => localParticipant.setMicrophoneEnabled(!isMicrophoneEnabled)} />
          {video ? (
            <Button variant="secondary" title={isCameraEnabled ? 'Matikan kamera' : 'Nyalakan kamera'}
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
  grid: { flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  tile: {
    flexGrow: 1, flexBasis: 280, minHeight: 200, borderRadius: radius.lg, overflow: 'hidden',
    backgroundColor: color.surfaceRaised, alignItems: 'center', justifyContent: 'center',
  },
  name: { color: color.text, fontSize: 18 },
  notice: { color: color.textMuted, textAlign: 'center' },
  controls: { flexDirection: 'row', gap: space.sm, justifyContent: 'center', padding: space.md, flexWrap: 'wrap' },
});
