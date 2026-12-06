import { useEffect, useRef, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Platform, Text, View, useWindowDimensions } from 'react-native';
import { getLocalMedia, startMesh } from '@/lib/p2p/session';
import type { Mesh } from '@/lib/p2p/mesh';
import { useT } from '@/lib/i18n';
import { radius, space, useColors } from '@/lib/theme';
import { MediaView } from './MediaView';
import { Button } from './ui';

/** Free P2P call or live room: mesh for calls, host→viewers star for live. Media is end-to-end encrypted (signed DTLS). */
export function P2PRoom({ topic, mode, video, allowUser, maxPeers, onLeave, onPeers, onLocalReady, leaveLabel }: {
  topic: string; mode: 'mesh' | 'host' | 'viewer'; video: boolean; allowUser?: (userId: string) => boolean; maxPeers?: number;
  onLeave: () => void; onPeers?: (n: number) => void; onLocalReady?: () => void; leaveLabel?: string;
}) {
  const t = useT();
  const c = useColors();
  const { width } = useWindowDimensions();
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [remotes, setRemotes] = useState<Map<string, MediaStream>>(new Map());
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(video);
  const [error, setError] = useState<string | null>(null);
  const [front, setFront] = useState(true);
  const meshRef = useRef<Mesh | null>(null);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let closed = false;
    (async () => {
      try {
        if (mode !== 'viewer') { stream = await getLocalMedia(video); if (closed) { stream.getTracks().forEach((tr) => tr.stop()); return; } setLocal(stream); onLocalReady?.(); }
        meshRef.current = startMesh({
          topic, roomId: topic, mode, localStream: stream, maxPeers, allowUser,
          onRemoteStream: (id, _u, s) => setRemotes((m) => new Map(m).set(id, s)),
          onPeerLeft: (id) => setRemotes((m) => { const n = new Map(m); n.delete(id); return n; }),
          onPeersChanged: (n) => onPeers?.(n),
          onRejected: (why) => { if (why === 'full') setError(t('live.full')); },
        });
      } catch (e) { setError((e as Error).message); }
    })();
    const watchdog = setTimeout(() => {
      const m = meshRef.current;
      if (m && m.peerCount > 0 && !m.connections().some((x) => x.state === 'connected')) setError(t('call.failed'));
    }, 25_000);
    return () => { closed = true; clearTimeout(watchdog); meshRef.current?.close(); stream?.getTracks().forEach((tr) => tr.stop()); };
  }, [topic, mode]);

  const toggleMic = () => { local?.getAudioTracks().forEach((tr) => { tr.enabled = !mic; }); setMic(!mic); };
  const toggleCam = () => { local?.getVideoTracks().forEach((tr) => { tr.enabled = !cam; }); setCam(!cam); };
  const flip = async () => {
    const track = local?.getVideoTracks()[0];
    if (!track) return;
    if (Platform.OS !== 'web') { (track as unknown as { _switchCamera?: () => void })._switchCamera?.(); setFront(!front); return; }
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: front ? 'environment' : 'user' } });
    const nt = s.getVideoTracks()[0];
    meshRef.current?.replaceTrack('video', nt);
    local!.removeTrack(track); track.stop(); local!.addTrack(nt);
    setLocal(new MediaStream(local!.getTracks()));
    setFront(!front);
  };

  const [since, setSince] = useState<number | null>(null);
  const [, tick] = useState(0);
  useEffect(() => { if (remotes.size && since == null) setSince(Date.now()); }, [remotes.size]);
  useEffect(() => { const h = setInterval(() => tick((n) => n + 1), 1000); return () => clearInterval(h); }, []);
  const elapsed = since ? Math.floor((Date.now() - since) / 1000) : 0;
  const clock = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, '0')}`;
  const tiles = [...remotes.entries()];
  const cols = width >= 900 ? Math.min(3, Math.max(1, tiles.length + (mode === 'mesh' ? 1 : 0))) : 1;
  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <Text style={{ color: '#ccc', textAlign: 'center', padding: space.sm }}>
        {mode === 'host' ? `🔴 ${t('live.watching', { n: tiles.length })}` : tiles.length ? `🔒 ${t('call.encrypted')}` : mode === 'viewer' ? t('live.waitingHost') : t('call.waiting')}
      </Text>
      {!video ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: space.md }}>
          <View style={{ width: 120, height: 120, borderRadius: 60, backgroundColor: c.surfaceRaised, alignItems: 'center', justifyContent: 'center',
            borderWidth: 3, borderColor: tiles.length ? c.accent : c.border }}>
            <Ionicons name={tiles.length ? 'call' : 'call-outline'} size={48} color={tiles.length ? c.accent : c.textMuted} />
          </View>
          <Text style={{ color: '#fff', fontSize: 28, fontVariant: ['tabular-nums'] }}>{tiles.length ? clock : '…'}</Text>
          <Text style={{ color: '#aaa' }}>{tiles.length ? t('call.people', { n: tiles.length + 1 }) : t('call.waiting')}</Text>
          {tiles.map(([id, st]) => <MediaView key={id} stream={st} style={{ width: 1, height: 1, opacity: 0 }} />)}
        </View>
      ) : (
      <View style={{ flex: 1, flexDirection: 'row', flexWrap: 'wrap', gap: space.sm, padding: space.sm }}>
        {mode === 'viewer' ? null : (mode === 'host' || !tiles.length) ? (
          <MediaView stream={local} mirror={front} muted style={{ flex: 1, minHeight: 240, borderRadius: radius.lg }} />
        ) : null}
        {mode !== 'host' ? tiles.map(([id, s]) => (
          <MediaView key={id} stream={s} cover={mode !== 'viewer'} style={{ flexBasis: `${100 / cols - 2}%`, flexGrow: 1, minHeight: 200, borderRadius: radius.lg }} />
        )) : null}
      </View>
      )}
      {video && mode === 'mesh' && tiles.length && local ? (
        <MediaView stream={local} mirror={front} muted style={{ position: 'absolute', right: space.md, top: 48, width: 110, height: 160, borderRadius: radius.md, borderWidth: 2, borderColor: c.accent }} />
      ) : null}
      {error ? <Text style={{ color: c.danger, textAlign: 'center', padding: space.sm }}>{error}</Text> : null}
      <View style={{ flexDirection: 'row', gap: space.sm, justifyContent: 'center', padding: space.md, flexWrap: 'wrap' }}>
        {mode !== 'viewer' ? (
          <>
            <Button small variant="secondary" title={mic ? t('call.mute') : t('call.unmute')} onPress={toggleMic} />
            {video ? <Button small variant="secondary" title={cam ? t('call.cameraOff') : t('call.cameraOn')} onPress={toggleCam} /> : null}
            {video ? <Button small variant="secondary" title={t('call.flip')} onPress={flip} /> : null}
          </>
        ) : null}
        <Button small variant="danger" title={leaveLabel ?? t('call.leave')} onPress={onLeave} />
      </View>
    </View>
  );
}
