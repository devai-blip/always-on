// Web: Safari plays HLS natively; other browsers use hls.js. Quality and speed menus, resume position.
import { useEffect, useRef, useState } from 'react';
import { View, type StyleProp, type ViewStyle } from 'react-native';
import Hls from 'hls.js';

export interface VideoPlayerProps {
  src: string; poster?: string; autoPlay?: boolean; loop?: boolean; muted?: boolean; style?: StyleProp<ViewStyle>;
  contentFit?: 'contain' | 'cover'; startAtMs?: number; onProgress?: (positionMs: number, durationMs: number) => void; controls?: boolean;
}

export function VideoPlayer({ src, poster, autoPlay = false, loop = false, muted = false, style, contentFit = 'contain', startAtMs, onProgress, controls = true }: VideoPlayerProps) {
  const ref = useRef<HTMLVideoElement | null>(null);
  const hlsRef = useRef<Hls | null>(null);
  const [levels, setLevels] = useState<{ i: number; h: number }[]>([]);
  const [level, setLevel] = useState(-1);
  const [rate, setRate] = useState(1);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    const seek = () => { if (startAtMs && video.currentTime < 1) video.currentTime = startAtMs / 1000; };
    video.addEventListener('loadedmetadata', seek, { once: true });
    if (!Hls.isSupported() && video.canPlayType('application/vnd.apple.mpegurl')) { video.src = src; return; }
    if (!Hls.isSupported()) return;
    const hls = new Hls({ capLevelToPlayerSize: true, startLevel: -1 });
    hlsRef.current = hls;
    hls.on(Hls.Events.MANIFEST_PARSED, () => setLevels(hls.levels.map((l, i) => ({ i, h: l.height })).sort((a, b) => b.h - a.h)));
    hls.loadSource(src);
    hls.attachMedia(video);
    return () => { hls.destroy(); hlsRef.current = null; };
  }, [src]);
  useEffect(() => {
    const v = ref.current;
    if (!v || !onProgress) return;
    let last = 0;
    const h = () => { if (Math.abs(v.currentTime - last) >= 5) { last = v.currentTime; onProgress(v.currentTime * 1000, (v.duration || 0) * 1000); } };
    v.addEventListener('timeupdate', h);
    return () => v.removeEventListener('timeupdate', h);
  }, [onProgress]);
  useEffect(() => { if (ref.current) ref.current.playbackRate = rate; }, [rate]);
  const sel = { background: 'rgba(0,0,0,0.6)', color: '#fff', border: '1px solid rgba(255,255,255,0.3)', borderRadius: 8, padding: '2px 6px', fontSize: 12 };
  return (
    <View style={[{ backgroundColor: '#000', overflow: 'hidden' }, style]}>
      <video ref={ref} poster={poster} controls={controls} playsInline autoPlay={autoPlay} muted={muted || autoPlay} loop={loop}
        style={{ width: '100%', height: '100%', objectFit: contentFit, background: '#000' }} />
      {controls && (levels.length > 1 || true) ? (
        <div style={{ position: 'absolute', top: 8, right: 8, display: 'flex', gap: 6 }}>
          {levels.length > 1 ? (
            <select aria-label="Kualitas" value={level} style={sel}
              onChange={(e) => { const l = Number(e.target.value); setLevel(l); if (hlsRef.current) hlsRef.current.currentLevel = l; }}>
              <option value={-1}>Auto</option>
              {levels.map((l) => <option key={l.i} value={l.i}>{l.h}p</option>)}
            </select>
          ) : null}
          <select aria-label="Kecepatan" value={rate} style={sel} onChange={(e) => setRate(Number(e.target.value))}>
            {[0.5, 0.75, 1, 1.25, 1.5, 2].map((r) => <option key={r} value={r}>{r}×</option>)}
          </select>
        </div>
      ) : null}
    </View>
  );
}
