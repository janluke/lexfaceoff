// Riconoscimento vocale nel browser: Vosk (WASM), offline, con vocabolario ristretto ai candidati.
// I file del modello e del worker stanno in public/ (vedi scripts/prepare-web.mjs).
import { createVoskClient, type KaldiRecognizer, type VoskClient } from '@lichess-org/vosk-browser';
import type { GameQuiz, LexiconEntry } from '@lexfaceoff/game-core';
import { hintsFor, toLexicon } from './hints';
import { MIC_DENIED, type MicPermission, type VoiceCallbacks, type VoiceSession } from './types';

const MAX_HINTS = 800;
/**
 * Modello Vosk italiano (48 MB): mirror su Hugging Face, che permette il download da altri siti.
 * Non sta tra i file dell'app perché supera il limite di 25 MB per file di Cloudflare Workers.
 * EXPO_PUBLIC_VOSK_MODEL_URL lo cambia (es. "/models/vosk-small-it.tar.gz" per la copia locale di `pnpm model`).
 */
const MODEL_URL = process.env.EXPO_PUBLIC_VOSK_MODEL_URL
  ?? 'https://huggingface.co/janluke/vosk-models/resolve/main/vosk-small-it.tar.gz';
let lexicon: LexiconEntry[] = [];
let client: VoskClient | null = null;

export const voiceSupported =
  typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof AudioWorkletNode !== 'undefined';
export const hintsForQuiz = (q: GameQuiz) => hintsFor(lexicon, q, MAX_HINTS);

const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
};
/** Microfono aperto da prepareMic prima della partita, che openVoice riusa (così il browser non chiede di nuovo). */
let preparedStream: MediaStream | null = null;
let micDenied = false;

/**
 * Chiede il permesso del microfono prima che parta la partita (e quindi il timer).
 * Va chiamata da un gesto dell'utente (tocco su "Gioca", "Sono pronto"...).
 */
export async function prepareMic(): Promise<MicPermission> {
  if (!voiceSupported) return 'unsupported';
  if (preparedStream?.getAudioTracks().some((t) => t.readyState === 'live')) return 'granted';
  try {
    preparedStream = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
    micDenied = false;
    return 'granted';
  } catch {
    preparedStream = null;
    micDenied = true; // anche se la richiesta è stata solo chiusa: in partita non la ripetiamo
    return 'denied';
  }
}

/** Chiude il microfono preparato se la partita non parte (es. si esce dalla sala d'attesa). */
export function releaseMic() {
  preparedStream?.getTracks().forEach((t) => t.stop());
  preparedStream = null;
}

const base = () => (typeof location !== 'undefined' ? location.pathname.replace(/[^/]*$/, '') : '/');

export async function openVoice(cb: VoiceCallbacks): Promise<VoiceSession> {
  if (micDenied) {
    cb.onStatus('error', MIC_DENIED);
    throw new Error(MIC_DENIED);
  }
  cb.onStatus('loading');
  try {
    if (!lexicon.length) lexicon = toLexicon(await (await fetch(`${base()}lexicon-it.json`)).json());
    client ??= await createVoskClient({
      modelUrl: MODEL_URL,
      workerUrl: `${base()}vosk/vosk.worker.js`,
      wasmUrl: `${base()}vosk/vosk.wasm`,
      logLevel: -1,
    });
  } catch (e) {
    cb.onStatus('error', String((e as Error).message ?? e));
    throw e;
  }
  const live = preparedStream?.getAudioTracks().some((t) => t.readyState === 'live');
  const stream = live ? preparedStream! : await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
  preparedStream = null; // da qui lo gestisce la sessione, che lo chiude in close()
  const ctx = new AudioContext();
  await ctx.resume();
  await ctx.audioWorklet.addModule(`${base()}mic-worklet.js`);
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'mic-capture');
  const mute = ctx.createGain();
  mute.gain.value = 0;
  source.connect(node).connect(mute).connect(ctx.destination);

  const vosk = client;
  let rec: KaldiRecognizer | null = null;
  const drop = () => {
    rec?.remove();
    rec = null;
  };
  node.port.onmessage = (e: MessageEvent<Float32Array>) => rec?.acceptWaveformFloat(e.data, ctx.sampleRate);
  cb.onStatus('ready');

  return {
    listen(hints) {
      drop();
      const r = new vosk.KaldiRecognizer(ctx.sampleRate, JSON.stringify([...hints.map((h) => h.toLowerCase()), '[unk]']));
      r.on('partialresult', (m) => {
        if (m.event === 'partialresult' && m.result.partial) cb.onText([m.result.partial], false);
      });
      r.on('result', (m) => {
        if (m.event === 'result' && m.result.text) cb.onText([m.result.text], true);
      });
      rec = r;
      cb.onStatus('listening');
    },
    pause() {
      drop();
      cb.onStatus('ready');
    },
    close() {
      drop();
      stream.getTracks().forEach((t) => t.stop());
      void ctx.close();
      cb.onStatus('off');
    },
  };
}
