// Browser harness for the P2P mesh test (bundled with esbuild, driven by Playwright).
import sodium from 'libsodium-wrappers';
import { createE2EE, memoryTrustStore, type DeviceKeys, type DeviceRecord } from '@always-on/e2ee';
import { Mesh, type SignalMessage } from '../lib/p2p/mesh';

const remotes = new Map<string, MediaStream>();
let rejected = 0;
declare global { interface Window { startPeer: (c: Cfg) => Promise<void>; peerStatus: () => Promise<unknown>; mesh?: Mesh } }
interface Cfg { userId: string; device: DeviceKeys; records: Record<string, DeviceRecord>; mode: 'mesh' | 'host' | 'viewer'; tamper?: boolean }

window.startPeer = async (cfg) => {
  await sodium.ready;
  const e = createE2EE(sodium as never);
  const trust = memoryTrustStore();
  const stream = cfg.mode === 'viewer' ? null : await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
  const bc = new BroadcastChannel('room-' + cfg.mode.replace('viewer', 'host'));
  const send = (m: SignalMessage) => {
    // a man-in-the-middle on the signaling path swaps the DTLS fingerprint
    if (cfg.tamper && m.sdp) m = { ...m, sdp: m.sdp.replace(/a=fingerprint:sha-256 [0-9A-F:]+/g, 'a=fingerprint:sha-256 ' + 'AB:'.repeat(31) + 'AB') };
    bc.postMessage(m);
  };
  const mesh = new Mesh({
    roomId: 'room-1', me: { userId: cfg.userId, deviceId: cfg.device.deviceId }, mode: cfg.mode,
    signaling: { send, onMessage: (cb) => { bc.onmessage = (ev) => cb(ev.data); }, close: () => bc.close() },
    localStream: stream, iceServers: [],
    sign: (d) => e.signBlob(cfg.device, 'p2p', d),
    verify: (u, dev, d, s) => { const r = cfg.records[dev]; return !!r && r.userId === u && e.verifyBlob(r, 'p2p', d, s, trust); },
    onRemoteStream: (id, _u, s) => { remotes.set(id, s); },
    onRejected: () => { rejected++; },
  });
  window.mesh = mesh;
  mesh.start();
};

window.peerStatus = async () => ({
  remoteVideo: [...remotes.values()].filter((s) => s.getVideoTracks().some((t) => t.readyState === 'live')).length,
  connected: (window.mesh?.connections() ?? []).filter((c) => c.state === 'connected').length,
  peers: window.mesh?.peerCount ?? 0,
  bytes: (await window.mesh?.inboundBytes()) ?? 0,
  rejected,
});
