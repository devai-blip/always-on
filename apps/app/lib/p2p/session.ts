// Glue between the P2P mesh, Supabase Realtime (private channels, RLS-checked) and device keys.
import { supabase } from '../supabase';
import { currentDeviceId, currentUserId, signBlob, verifyBlob } from '../e2ee';
import { TURN_CREDENTIAL, TURN_URL, TURN_USERNAME } from '../config';
import { FREE_ICE_SERVERS, Mesh, type MeshOptions, type SignalMessage, type Signaling } from './mesh';

export function realtimeSignaling(topic: string): Signaling {
  let handler: (m: SignalMessage) => void = () => {};
  const queue: SignalMessage[] = [];
  let joined = false;
  const ch = supabase.channel(topic, { config: { private: true, broadcast: { self: false, ack: false } } })
    .on('broadcast', { event: 'signal' }, (msg) => handler(msg.payload as SignalMessage))
    .subscribe((status) => {
      if (status === 'SUBSCRIBED') { joined = true; queue.splice(0).forEach((m) => ch.send({ type: 'broadcast', event: 'signal', payload: m })); }
    });
  return {
    send: (m) => { if (joined) ch.send({ type: 'broadcast', event: 'signal', payload: m }); else queue.push(m); },
    onMessage: (cb) => { handler = cb; },
    close: () => { supabase.removeChannel(ch); },
  };
}

export const iceServers = (): RTCIceServer[] => TURN_URL
  ? [...FREE_ICE_SERVERS, { urls: TURN_URL, username: TURN_USERNAME, credential: TURN_CREDENTIAL }]
  : FREE_ICE_SERVERS;

export function startMesh(o: Omit<MeshOptions, 'me' | 'signaling' | 'sign' | 'verify' | 'iceServers'> & {
  topic: string; allowUser?: (userId: string) => boolean;
}): Mesh {
  const me = { userId: currentUserId()!, deviceId: currentDeviceId()! };
  const mesh = new Mesh({
    ...o, me, iceServers: iceServers(), signaling: realtimeSignaling(o.topic),
    sign: (data) => signBlob('p2p', data),
    verify: async (fromUser, fromDevice, data, sig) =>
      (o.allowUser ? o.allowUser(fromUser) : true) && verifyBlob(fromUser, fromDevice, 'p2p', data, sig),
  });
  mesh.start();
  return mesh;
}

export async function getLocalMedia(video: boolean): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true } as MediaTrackConstraints,
    video: video ? { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } : false,
  });
}
