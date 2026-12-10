// Videochiamata tra i due giocatori: WebRTC diretto, segnalazione via stanza del duello.
// Stesso codice per browser e Android: sull'app nativa react-native-webrtc registra le stesse API globali.
// Schema "perfect negotiation": entrambi possono rinegoziare, il giocatore "educato" cede in caso di collisione.
import type { CallCallbacks, VideoCall } from './types';

type Signal = { description?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit | null; bye?: boolean };

export async function startCall(opts: { polite: boolean; iceServers: RTCIceServer[] } & CallCallbacks): Promise<VideoCall> {
  opts.onState('starting');
  const local = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
    audio: { echoCancellation: true, noiseSuppression: true },
  });
  opts.onLocal(local);
  const pc = new RTCPeerConnection({ iceServers: opts.iceServers });
  const remote = new MediaStream();
  let makingOffer = false;
  let ignoreOffer = false;
  let stopped = false;

  local.getTracks().forEach((t) => pc.addTrack(t, local));
  pc.addEventListener('track', (e) => {
    remote.addTrack(e.track);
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
    else if (s === 'failed') opts.onState('failed', 'connessione non riuscita');
    else if (s === 'connecting' || s === 'new') opts.onState('connecting');
  });
  opts.onState('connecting');
  // Avvisa l'altro che siamo pronti: chi è già pronto rinegozia, così l'ordine di arrivo non conta.
  opts.signal({ bye: false } satisfies Signal);

  return {
    async handle(raw) {
      if (stopped) return;
      const msg = raw as Signal;
      try {
        if (msg.bye === false) {
          // L'altro è appena arrivato: se non sono "educato" faccio io l'offerta.
          if (!opts.polite) {
            if (pc.signalingState === 'stable') {
              makingOffer = true;
              await pc.setLocalDescription();
              makingOffer = false;
            }
            // Se un'offerta era già partita prima che l'altro ascoltasse, la si rimanda.
            if (pc.localDescription?.type === 'offer') opts.signal({ description: pc.localDescription.toJSON() } satisfies Signal);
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
    setMic(on) {
      local.getAudioTracks().forEach((t) => (t.enabled = on));
    },
    setCamera(on) {
      local.getVideoTracks().forEach((t) => (t.enabled = on));
    },
    stop() {
      stopped = true;
      opts.signal({ bye: true } satisfies Signal);
      pc.close();
      local.getTracks().forEach((t) => t.stop());
      opts.onLocal(null);
      opts.onRemote(null);
      opts.onState('idle');
    },
  };
}
