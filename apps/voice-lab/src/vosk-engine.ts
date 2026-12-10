import { createVoskClient, type VoskClient } from '@lichess-org/vosk-browser';
import workerUrl from '@lichess-org/vosk-browser/dist/vosk.worker.js?url';
import wasmUrl from '@lichess-org/vosk-browser/dist/vosk.wasm?url';
import type { Hypothesis, RecognitionRound, VoiceEngine } from './engine';

export async function loadVoskEngine(modelUrl: string): Promise<VoiceEngine> {
  const client: VoskClient = await createVoskClient({ modelUrl, workerUrl, wasmUrl, logLevel: -1 });
  return {
    name: 'vosk-small-it',
    startRound(sampleRate, vocabulary) {
      const grammar = vocabulary ? JSON.stringify([...vocabulary, '[unk]']) : undefined;
      const rec = new client.KaldiRecognizer(sampleRate, grammar);
      const listeners: ((h: Hypothesis) => void)[] = [];
      rec.on('partialresult', (m) => {
        if (m.event === 'partialresult' && m.result.partial) listeners.forEach((l) => l({ text: m.result.partial, final: false }));
      });
      rec.on('result', (m) => {
        if (m.event === 'result' && m.result.text) listeners.forEach((l) => l({ text: m.result.text, final: true }));
      });
      let stopped = false;
      const round: RecognitionRound = {
        feed(chunk, rate) {
          if (!stopped) rec.acceptWaveformFloat(chunk, rate);
        },
        onHypothesis(cb) {
          listeners.push(cb);
        },
        stop() {
          stopped = true;
          rec.remove();
        },
      };
      return round;
    },
  };
}
