// Riconoscimento vocale nel browser: Vosk (WASM), offline, con vocabolario ristretto ai candidati.
// I file del modello e del worker stanno in public/ (vedi scripts/prepare-web.mjs).
// Vosk è la nostra build in vendor/vosk-browser: aggiunge le ipotesi alternative (setMaxAlternatives).
import { createModel, type KaldiRecognizer, type Model } from '@lexfaceoff/vosk-browser';
import type { GameQuiz, LexiconEntry, NearWords } from '@lexfaceoff/game-core';
import { hintsFor, toLexicon } from './hints';
import type { VoiceCallbacks, VoiceSession } from './types';

const MAX_HINTS = 800;
/**
 * Ipotesi alternative per ogni risultato finale. La risposta è giusta se la soluzione è tra queste:
 * le varianti vicine nella grammatica fanno rifiutare "carrozziere" per "carrozzeria", le alternative
 * evitano di rifiutare la parola giusta quando Vosk esita tra lei e una variante (compressore/compressori).
 */
const MAX_ALTERNATIVES = 10;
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
export const hintsForQuiz = (q: GameQuiz) => hintsFor(lexicon, near, q, MAX_HINTS);

const base = () => (typeof location !== 'undefined' ? location.pathname.replace(/[^/]*$/, '') : '/');

export async function openVoice(cb: VoiceCallbacks): Promise<VoiceSession> {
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
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
  });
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
