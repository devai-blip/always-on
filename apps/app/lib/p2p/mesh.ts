/**
 * Free peer-to-peer calls and live streams over WebRTC — no media server, no account.
 *
 * - Calls: full mesh, every participant connects to every other (good up to ~6 people).
 * - Live: star, the host sends to each viewer (limited by the host's upload, ~20 viewers).
 * - Media is encrypted in transit by DTLS-SRTP between the devices themselves. The
 *   signaling server could swap DTLS fingerprints (man-in-the-middle), so every offer and
 *   answer carries the sender device's signature over its fingerprints, checked against
 *   that device's certificate. A tampered SDP is dropped: the call is end-to-end encrypted.
 * - Signaling runs over any transport (Supabase Realtime private channel in the app,
 *   BroadcastChannel in tests). Uses the global RTCPeerConnection (browsers; on Android/iOS
 *   react-native-webrtc's registerGlobals provides it).
 */

export interface SignalMessage {
  type: 'hello' | 'offer' | 'answer' | 'ice' | 'bye' | 'full';
  from: string;          // device id
  fromUser: string;      // user id
  to?: string;           // device id, absent = everyone
  sdp?: string;
  sig?: string;
  candidate?: RTCIceCandidateInit;
  role?: 'host' | 'viewer' | 'peer';
}

export interface Signaling {
  send(msg: SignalMessage): void;
  onMessage(cb: (msg: SignalMessage) => void): void;
  close(): void;
}

export interface MeshOptions {
  roomId: string;
  me: { userId: string; deviceId: string };
  mode: 'mesh' | 'host' | 'viewer';
  signaling: Signaling;
  localStream: MediaStream | null;
  iceServers?: RTCIceServer[];
  maxPeers?: number;
  sign: (data: string) => string | Promise<string>;
  verify: (fromUser: string, fromDevice: string, data: string, sig: string) => boolean | Promise<boolean>;
  onRemoteStream?: (deviceId: string, userId: string, stream: MediaStream) => void;
  onPeerLeft?: (deviceId: string) => void;
  onPeersChanged?: (count: number) => void;
  onRejected?: (reason: string) => void;
  log?: (msg: string) => void;
}

export const FREE_ICE_SERVERS: RTCIceServer[] = [
  { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

/** The DTLS fingerprints of an SDP, normalised: what the signature covers. */
export function fingerprintsOf(sdp: string): string {
  const fps = sdp.split(/\r?\n/).filter((l) => l.startsWith('a=fingerprint:')).map((l) => l.slice(14).trim().toUpperCase());
  return [...new Set(fps)].sort().join(',');
}

export const signedData = (roomId: string, type: 'offer' | 'answer', from: string, to: string, sdp: string) =>
  `${roomId}|${type}|${from}|${to}|${fingerprintsOf(sdp)}`;

export const helloData = (roomId: string, from: string, to?: string) => `${roomId}|hello|${from}|${to ?? '*'}`;

interface Peer { pc: RTCPeerConnection; userId: string; pending: RTCIceCandidateInit[]; remoteSet: boolean }

export class Mesh {
  private peers = new Map<string, Peer>();
  private known = new Set<string>();
  private closed = false;
  constructor(private o: MeshOptions) {
    o.signaling.onMessage((m) => { this.handle(m).catch((e) => this.log(`signal error: ${(e as Error).message}`)); });
  }

  private log(m: string) { this.o.log?.(m); }
  private role(): SignalMessage['role'] { return this.o.mode === 'mesh' ? 'peer' : this.o.mode; }

  private async hello(to?: string) {
    const sig = await this.o.sign(helloData(this.o.roomId, this.o.me.deviceId, to));
    this.o.signaling.send({ type: 'hello', from: this.o.me.deviceId, fromUser: this.o.me.userId, to, role: this.role(), sig });
  }

  start() { this.hello().catch((e) => this.log(`hello failed: ${(e as Error).message}`)); }

  /** Connection state per peer (for UI and tests). */
  connections() {
    return [...this.peers.entries()].map(([deviceId, p]) => ({ deviceId, userId: p.userId, state: p.pc.connectionState }));
  }

  /** Bytes of media received so far, summed over peers (proves media really flows). */
  async inboundBytes(): Promise<number> {
    let n = 0;
    for (const p of this.peers.values()) {
      const stats = await p.pc.getStats();
      stats.forEach((r) => { if (r.type === 'inbound-rtp') n += (r as { bytesReceived?: number }).bytesReceived ?? 0; });
    }
    return n;
  }

  get peerCount() { return this.peers.size; }

  private shouldOffer(other: string, otherRole?: SignalMessage['role']): boolean {
    if (this.o.mode === 'host') return otherRole === 'viewer';
    if (this.o.mode === 'viewer') return false;          // the host always offers to viewers
    return this.o.me.deviceId < other;                     // mesh: lower id offers, no glare
  }

  private createPeer(deviceId: string, userId: string): Peer {
    const pc = new RTCPeerConnection({ iceServers: this.o.iceServers ?? FREE_ICE_SERVERS });
    const peer: Peer = { pc, userId, pending: [], remoteSet: false };
    this.peers.set(deviceId, peer);
    this.o.onPeersChanged?.(this.peers.size);
    if (this.o.localStream && this.o.mode !== 'viewer') {
      for (const t of this.o.localStream.getTracks()) pc.addTrack(t, this.o.localStream);
    }
    if (this.o.mode === 'viewer') {
      pc.addTransceiver('video', { direction: 'recvonly' });
      pc.addTransceiver('audio', { direction: 'recvonly' });
    }
    pc.onicecandidate = (ev) => {
      if (ev.candidate) this.o.signaling.send({ type: 'ice', from: this.o.me.deviceId, fromUser: this.o.me.userId, to: deviceId, candidate: ev.candidate.toJSON() });
    };
    pc.ontrack = (ev) => {
      const stream = ev.streams[0] ?? new MediaStream([ev.track]);
      this.o.onRemoteStream?.(deviceId, userId, stream);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') this.drop(deviceId);
    };
    return peer;
  }

  private drop(deviceId: string) {
    const p = this.peers.get(deviceId);
    if (!p) return;
    this.peers.delete(deviceId);
    this.known.delete(deviceId);
    try { p.pc.close(); } catch { /* already closed */ }
    this.o.onPeerLeft?.(deviceId);
    this.o.onPeersChanged?.(this.peers.size);
  }

  private async offerTo(deviceId: string, userId: string) {
    if (this.o.maxPeers && this.peers.size >= this.o.maxPeers) {
      this.o.signaling.send({ type: 'full', from: this.o.me.deviceId, fromUser: this.o.me.userId, to: deviceId });
      return;
    }
    const peer = this.peers.get(deviceId) ?? this.createPeer(deviceId, userId);
    const offer = await peer.pc.createOffer();
    await peer.pc.setLocalDescription(offer);
    const sdp = peer.pc.localDescription!.sdp;
    const sig = await this.o.sign(signedData(this.o.roomId, 'offer', this.o.me.deviceId, deviceId, sdp));
    this.o.signaling.send({ type: 'offer', from: this.o.me.deviceId, fromUser: this.o.me.userId, to: deviceId, sdp, sig });
  }

  private async handle(m: SignalMessage) {
    if (this.closed || m.from === this.o.me.deviceId) return;
    if (m.to && m.to !== this.o.me.deviceId) return;
    switch (m.type) {
      case 'hello': {
        if (this.known.has(m.from)) return;
        // unknown or unauthorised devices are ignored before any connection (no IP addresses leak)
        if (!m.sig || !(await this.o.verify(m.fromUser, m.from, helloData(this.o.roomId, m.from, m.to), m.sig))) {
          this.log(`ignored hello from ${m.from}: bad signature`);
          this.o.onRejected?.('signature');
          return;
        }
        this.known.add(m.from);
        if (this.shouldOffer(m.from, m.role)) await this.offerTo(m.from, m.fromUser);
        else if (!m.to) await this.hello(m.from);
        return;
      }
      case 'offer':
      case 'answer': {
        if (!m.sdp || !m.sig) return;
        const ok = await this.o.verify(m.fromUser, m.from, signedData(this.o.roomId, m.type, m.from, this.o.me.deviceId, m.sdp), m.sig);
        if (!ok) {
          this.log(`dropped ${m.type} from ${m.from}: bad signature`);
          this.o.onRejected?.('signature');
          return;
        }
        if (m.type === 'offer') {
          if (this.o.mode === 'host') return; // the host only sends offers
          this.known.add(m.from);
          const peer = this.peers.get(m.from) ?? this.createPeer(m.from, m.fromUser);
          await peer.pc.setRemoteDescription({ type: 'offer', sdp: m.sdp });
          peer.remoteSet = true;
          for (const c of peer.pending.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {});
          const answer = await peer.pc.createAnswer();
          await peer.pc.setLocalDescription(answer);
          const sdp = peer.pc.localDescription!.sdp;
          const sig = await this.o.sign(signedData(this.o.roomId, 'answer', this.o.me.deviceId, m.from, sdp));
          this.o.signaling.send({ type: 'answer', from: this.o.me.deviceId, fromUser: this.o.me.userId, to: m.from, sdp, sig });
        } else {
          const peer = this.peers.get(m.from);
          if (!peer || peer.remoteSet) return;
          await peer.pc.setRemoteDescription({ type: 'answer', sdp: m.sdp });
          peer.remoteSet = true;
          for (const c of peer.pending.splice(0)) await peer.pc.addIceCandidate(c).catch(() => {});
        }
        return;
      }
      case 'ice': {
        const peer = this.peers.get(m.from);
        if (!peer || !m.candidate) return;
        if (peer.remoteSet) await peer.pc.addIceCandidate(m.candidate).catch(() => {});
        else peer.pending.push(m.candidate);
        return;
      }
      case 'full':
        this.o.onRejected?.('full');
        return;
      case 'bye':
        this.drop(m.from);
        return;
    }
  }

  /** Swap the outgoing camera/mic track (mute is done by `track.enabled`). */
  replaceTrack(kind: 'audio' | 'video', track: MediaStreamTrack | null) {
    for (const p of this.peers.values()) {
      const sender = p.pc.getSenders().find((s) => s.track?.kind === kind || (!s.track && kind === 'video'));
      sender?.replaceTrack(track).catch(() => {});
    }
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    try { this.o.signaling.send({ type: 'bye', from: this.o.me.deviceId, fromUser: this.o.me.userId }); } catch { /* channel gone */ }
    for (const id of [...this.peers.keys()]) this.drop(id);
    this.o.signaling.close();
  }
}
