// Speech recognition in the browser with Vosk (WASM), offline, with a large vocabulary of common words.
// Used where the Web Speech API is missing (Firefox).
// Model and worker files live in public/ (see scripts/prepare-web.mjs).
// Vosk is our build in vendor/vosk-browser: it adds alternative hypotheses (setMaxAlternatives).
import { createModel, type KaldiRecognizer, type Model } from '@lexfaceoff/vosk-browser';
import type { GameQuiz, LexiconEntry, NearWords } from '@lexfaceoff/game-core';
import { openVocabularyFor, toLexicon } from './hints';
import type { VoiceCallbacks, VoiceSession } from './types';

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
 * Italian Vosk model (48 MB): mirror on Hugging Face, which allows cross-origin downloads.
 * It isn't bundled with the app because it exceeds Cloudflare Workers' 25 MB per-file limit.
 * EXPO_PUBLIC_VOSK_MODEL_URL overrides it (e.g. "/models/vosk-small-it.tar.gz" for the local copy from `pnpm model`).
 */
const MODEL_URL = process.env.EXPO_PUBLIC_VOSK_MODEL_URL
  ?? 'https://huggingface.co/janluke/vosk-models/resolve/main/vosk-small-it.tar.gz';
let lexicon: LexiconEntry[] = [];
let near: NearWords = {};
let client: Model | null = null;

export const voskSupported =
  typeof window !== 'undefined' && !!navigator.mediaDevices?.getUserMedia && typeof AudioWorkletNode !== 'undefined';
export const voskHintsForQuiz = (q: GameQuiz) => openVocabularyFor(lexicon, near, q, VOCABULARY_SIZE);
/** Vocabolario generico senza la risposta (online, quando il client non ha la parola). */
export const voskHintsOpen = () => lexicon.slice(0, VOCABULARY_SIZE).map((e) => e.word);

const base = () => (typeof location !== 'undefined' ? location.pathname.replace(/[^/]*$/, '') : '/');

/** `takeStream` hands over the microphone opened by prepareMic, if still live. */
export async function openVosk(cb: VoiceCallbacks, takeStream: () => Promise<MediaStream>): Promise<VoiceSession> {
  cb.onStatus('loading');
  try {
    if (!lexicon.length) {
      const [lex, nw] = await Promise.all(
        ['lexicon-it.json', 'near-words-it.json'].map(async (f) => (await fetch(`${base()}${f}`)).json()),
      );
      lexicon = toLexicon(lex);
      near = nw;
    }
    // The worker asks for its files as "npm/vosk/<file>": they live in public/vosk/.
    client ??= await createModel(MODEL_URL, (f) => `${base()}vosk/${f.split('/').pop()}`, -1);
  } catch (e) {
    cb.onStatus('error', String((e as Error).message ?? e));
    throw e;
  }
  const stream = await takeStream(); // owned by this session from now on, closed in close()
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
