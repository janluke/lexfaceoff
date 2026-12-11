// Speech recognition in the browser with the Web Speech API (Chrome, Edge, Safari), as in the 2019 prototype
// (janluke/puzzle-game-proto, src/speech.js): open vocabulary, and the answer counts only if one of the
// alternatives (interim ones included) is exactly the word. No candidate list: whatever is said is
// transcribed as itself, so similar or made-up words don't turn into the answer.
// On Chrome/Edge the on-device model is used when its Italian pack is installed; otherwise the
// browser's cloud service transcribes the audio.
import type { VoiceCallbacks, VoiceSession } from './types';
import { MIC_DENIED } from './types';

const LANG = 'it-IT';
const MAX_ALTERNATIVES = 3;

// Minimal typings: the Web Speech API isn't in every TypeScript DOM lib, and Chrome still prefixes it.
interface SpeechAlternative { transcript: string; confidence: number }
interface SpeechResult { readonly length: number; readonly isFinal: boolean; [i: number]: SpeechAlternative }
interface SpeechResultEvent { resultIndex: number; results: { readonly length: number; [i: number]: SpeechResult } }
interface SpeechErrorEvent { error: string; message: string }
interface Recognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  processLocally?: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((e: SpeechResultEvent) => void) | null;
  onerror: ((e: SpeechErrorEvent) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
interface RecognitionClass {
  new (): Recognition;
  available?(opts: { langs: string[]; processLocally: boolean }): Promise<string>;
}

function recognitionClass(): RecognitionClass | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionClass; webkitSpeechRecognition?: RecognitionClass };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const webSpeechSupported = !!recognitionClass();

/** True if the browser can recognize Italian on the device (no audio sent to a server). */
async function localAvailable(cls: RecognitionClass): Promise<boolean> {
  try {
    return (await cls.available?.({ langs: [LANG], processLocally: true })) === 'available';
  } catch {
    return false;
  }
}

export async function openWebSpeech(cb: VoiceCallbacks): Promise<VoiceSession> {
  const cls = recognitionClass();
  if (!cls) throw new Error('Web Speech API not supported');
  cb.onStatus('loading');
  const local = await localAvailable(cls);

  let wanted = false; // listening requested (between listen() and pause()/close())
  let running = false; // the recognizer is started (between start() and onend)
  let closed = false;

  const rec = new cls();
  rec.lang = LANG;
  rec.continuous = true;
  rec.interimResults = true;
  rec.maxAlternatives = MAX_ALTERNATIVES;
  if (local) rec.processLocally = true;

  const start = () => {
    if (!wanted || running || closed) return;
    try {
      rec.start();
      running = true;
    } catch {
      // Already starting: onend will retry.
    }
  };
  rec.onstart = () => {
    if (wanted) cb.onStatus('listening');
  };
  // Sessions end on their own after silence or a network hiccup: restart while still wanted.
  rec.onend = () => {
    running = false;
    start();
  };
  rec.onresult = (e) => {
    if (!wanted) return;
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const result = e.results[i]!;
      const texts: string[] = [];
      for (let j = 0; j < result.length; j++) texts.push(result[j]!.transcript);
      cb.onText(texts, result.isFinal);
    }
  };
  rec.onerror = (e) => {
    if (e.error === 'no-speech' || e.error === 'aborted') return;
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed') {
      wanted = false;
      cb.onStatus('error', MIC_DENIED);
      return;
    }
    cb.onStatus('error', e.message || e.error);
  };

  cb.onStatus('ready');
  return {
    listen() {
      wanted = true;
      if (running) cb.onStatus('listening');
      else start();
    },
    pause() {
      wanted = false;
      if (running) rec.abort();
      cb.onStatus('ready');
    },
    close() {
      closed = true;
      wanted = false;
      if (running) rec.abort();
      cb.onStatus('off');
    },
  };
}
