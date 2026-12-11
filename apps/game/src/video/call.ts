// Audio/video call between the two players: direct WebRTC, signalling through the duel room.
// Each player sends only what they turned on (camera and/or microphone); the other receives it without sending anything.
// "Perfect negotiation": both sides may renegotiate, the "polite" one yields on collisions.
import type { LocalMedia, MediaKind } from './media';
import type { CallCallbacks, VideoCall } from './types';

type Signal = { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit | null; hello?: boolean; bye?: boolean };

export function startCall(opts: { polite: boolean; iceServers: RTCIceServer[]; media: LocalMedia } & CallCallbacks): VideoCall {
  const pc = new RTCPeerConnection({ iceServers: opts.iceServers });
  const remote = new MediaStream();
  const senders: Partial<Record<MediaKind, RTCRtpSender>> = {};
  const holder = new MediaStream();
  let makingOffer = false;
  let ignoreOffer = false;
  let stopped = false;

  /** Sends the own tracks that are on; a track turned off is replaced by nothing (no renegotiation needed). */
  const syncTracks = () => {
    if (stopped) return;
    for (const kind of ['audio', 'video'] as const) {
      const track = opts.media.track(kind);
      const sender = senders[kind];
      if (track && !sender) senders[kind] = pc.addTrack(track, holder);
      else if (sender && sender.track !== track) void sender.replaceTrack(track).catch((e) => opts.onState('failed', String(e)));
    }
  };
  const unsubscribe = opts.media.onChange(syncTracks);

  pc.addEventListener('track', (e) => {
    remote.addTrack(e.track);
    e.track.addEventListener('ended', () => {
      remote.removeTrack(e.track);
      opts.onRemote(remote.getTracks().length ? remote : null);
    });
    opts.onRemote(remote);
  });
  pc.addEventListener('icecandidate', (e) => opts.signal({ candidate: e.candidate?.toJSON() ?? null } satisfies Signal));
  pc.addEventListener('negotiationneeded', async () => {
    try {
      makingOffer = true;
      await pc.setLocalDescription();
      opts.signal({ description: pc.localDescription!.toJSON() } satisfies Signal);
    } catch (e) {
      opts.onState('failed', String(e));
    } finally {
      makingOffer = false;
    }
  });
  pc.addEventListener('connectionstatechange', () => {
    const s = pc.connectionState;
    if (s === 'connected') opts.onState('connected');
    else if (s === 'failed') opts.onState('failed', 'connection failed');
    else if (s === 'connecting' || s === 'new') opts.onState('connecting');
  });

  opts.onState('connecting');
  // If neither side sends anything yet, the impolite side still opens the connection, receive-only,
  // so tracks turned on later only need a renegotiation.
  if (!opts.polite) {
    pc.addTransceiver('audio', { direction: 'recvonly' });
    pc.addTransceiver('video', { direction: 'recvonly' });
  }
  syncTracks();
  // Tells the other side we are listening: whoever was already there re-sends its offer, so arrival order does not matter.
  opts.signal({ hello: true } satisfies Signal);

  return {
    async handle(raw) {
      if (stopped) return;
      const msg = raw as Signal;
      try {
        if (msg.hello) {
          if (!opts.polite && pc.localDescription?.type === 'offer') {
            opts.signal({ description: pc.localDescription.toJSON() } satisfies Signal);
          } else if (!opts.polite && pc.signalingState === 'stable') {
            makingOffer = true;
            await pc.setLocalDescription(await pc.createOffer({ iceRestart: pc.connectionState === 'failed' }));
            makingOffer = false;
            opts.signal({ description: pc.localDescription!.toJSON() } satisfies Signal);
          }
          return;
        }
        if (msg.bye) {
          opts.onRemote(null);
          return;
        }
        if (msg.description) {
          const collision = msg.description.type === 'offer' && (makingOffer || pc.signalingState !== 'stable');
          ignoreOffer = !opts.polite && collision;
          if (ignoreOffer) return;
          await pc.setRemoteDescription(msg.description);
          if (msg.description.type === 'offer') {
            await pc.setLocalDescription();
            opts.signal({ description: pc.localDescription!.toJSON() } satisfies Signal);
          }
        } else if (msg.candidate !== undefined) {
          try {
            await pc.addIceCandidate(msg.candidate ?? undefined);
          } catch (e) {
            if (!ignoreOffer) throw e;
          }
        }
      } catch (e) {
        opts.onState('failed', String(e));
      }
    },
    stop() {
      if (stopped) return;
      stopped = true;
      unsubscribe();
      opts.signal({ bye: true } satisfies Signal);
      pc.close();
      opts.onRemote(null);
      opts.onState('idle');
    },
  };
}
