// Speech recognition in the browser: Vosk (WASM), offline, with a large vocabulary of common words.
// Model and worker files live in public/ (see scripts/prepare-web.mjs).
// Vosk is our build in vendor/vosk-browser: it adds alternative hypotheses (setMaxAlternatives).
import { createModel, type KaldiRecognizer, type Model } from '@lexfaceoff/vosk-browser';
import type { GameQuiz, LexiconEntry, NearWords } from '@lexfaceoff/game-core';
import { openVocabularyFor, toLexicon } from './hints';
import { MIC_DENIED, type MicPermission, type VoiceCallbacks, type VoiceSession } from './types';

/**
 * Words in the recognizer's vocabulary. Measured on synthetic speech: with 800 candidates ~20% of
 * similar-sounding words were taken for the answer; with 20,000 common words ~3%.
 */
const VOCABULARY_SIZE = 20000;
/**
 * Alternative hypotheses per final result: the answer counts if it is among them, so a correctly
 * spoken word isn't lost when Vosk hesitates between it and a close variant (compressore/compressori).
 */
const MAX_ALTERNATIVES = 3;
/**
 * Modello Vosk italiano (48 MB): mirror su Hugging Face, che permette il download da altri siti.
 * Non sta tra i file dell'app perché supera il limite di 25 MB per file di Cloudflare Workers.
 * EXPO_PUBLIC_VOSK_MODEL_URL lo cambia (es. "/models/vosk-small-it.tar.gz" per la copia locale di `pnpm model`).
 */
const MODEL_URL = process.env.EXPO_PUBLIC_VOSK_MODEL_URL
  ?? 'https://huggingface.co/janluke/vosk-models/resolve/main/vosk-small-it.tar.gz';
let lexicon: LexiconEntry[] = [];
let near: NearWords = {};
let client: Model | null = null;

export const voiceSupported =
  typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof AudioWorkletNode !== 'undefined';
export const hintsForQuiz = (q: GameQuiz) => openVocabularyFor(lexicon, near, q, VOCABULARY_SIZE);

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
    if (!lexicon.length) {
      const [lex, nw] = await Promise.all(
        ['lexicon-it.json', 'near-words-it.json'].map(async (f) => (await fetch(`${base()}${f}`)).json()),
      );
      lexicon = toLexicon(lex);
      near = nw;
    }
    // Il worker chiede i suoi file come "npm/vosk/<file>": stanno in public/vosk/.
    client ??= await createModel(MODEL_URL, (f) => `${base()}vosk/${f.split('/').pop()}`, -1);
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
      r.setMaxAlternatives(MAX_ALTERNATIVES);
      r.on('result', (m) => {
        if (m.event !== 'result') return;
        const texts = (m.result.alternatives?.map((a) => a.text) ?? [m.result.text]).filter((t) => !!t);
        if (texts.length) cb.onText(texts, true);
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
