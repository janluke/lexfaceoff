// Riconoscimento vocale nativo del sistema (Android; iOS se un giorno faremo l'app).
import { ExpoSpeechRecognitionModule } from 'expo-speech-recognition';
import rawLexicon from '@lexfaceoff/lab-data/lexicon-it.json';
import near from '@lexfaceoff/lab-data/near-words-it.json';
import type { GameQuiz } from '@lexfaceoff/game-core';
import { hintsFor, toLexicon } from './hints';
import { MIC_DENIED, type MicPermission, type VoiceCallbacks, type VoiceSession } from './types';

const LANG = 'it-IT';
/** Limite prudente di parole suggerite al riconoscitore di sistema. */
const MAX_HINTS = 150;
const lexicon = toLexicon(rawLexicon as [string, number][]);

export const voiceSupported = true;
export const hintsForQuiz = (q: GameQuiz) => hintsFor(lexicon, near, q, MAX_HINTS);
/** Vocabolario generico senza la risposta (online, quando il client non ha la parola). */
export const hintsOpen = () => lexicon.slice(0, MAX_HINTS).map((e) => e.word);

let micDenied = false;

/** Chiede il permesso del microfono (e del riconoscimento vocale) prima che parta la partita. */
export async function prepareMic(): Promise<MicPermission> {
  try {
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    micDenied = !perm.granted;
  } catch {
    micDenied = true;
  }
  return micDenied ? 'denied' : 'granted';
}

/** Sul telefono non resta niente di aperto prima della partita. */
export function releaseMic() {}

/** The on-device choice is a browser setting: on the phone the system recognizer is used. */
export type OfflineVoiceState = 'unsupported' | 'unavailable' | 'downloadable' | 'downloading' | 'available';
export const offlineVoiceState = async (): Promise<OfflineVoiceState> => 'unsupported';
export const installOfflineVoice = async () => false;
export function setOfflineVoice(_enabled: boolean) {}

export async function openVoice(cb: VoiceCallbacks): Promise<VoiceSession> {
  // Il permesso si chiede prima della partita (prepareMic): qui non si mostra mai la richiesta.
  const perm = micDenied ? null : await ExpoSpeechRecognitionModule.getPermissionsAsync();
  if (!perm?.granted) {
    cb.onStatus('error', MIC_DENIED);
    throw new Error(MIC_DENIED);
  }
  cb.onStatus('loading');
  const onDevice = ExpoSpeechRecognitionModule.supportsOnDeviceRecognition();
  let hints: string[] | null = null; // null = non in ascolto
  let closed = false;

  const start = () => {
    if (!hints || closed) return;
    ExpoSpeechRecognitionModule.start({
      lang: LANG,
      interimResults: true,
      continuous: true,
      maxAlternatives: 5,
      contextualStrings: hints,
      requiresOnDeviceRecognition: onDevice,
    });
  };
  const subs = [
    ExpoSpeechRecognitionModule.addListener('result', (e) => {
      if (hints) cb.onText(e.results.map((r) => r.transcript), e.isFinal);
    }),
    // Alcuni dispositivi chiudono la sessione da soli: la riapriamo finché serve.
    ExpoSpeechRecognitionModule.addListener('end', () => start()),
    ExpoSpeechRecognitionModule.addListener('start', () => cb.onStatus('listening')),
    ExpoSpeechRecognitionModule.addListener('error', (e) => {
      if (e.error !== 'aborted' && e.error !== 'no-speech') cb.onStatus('error', e.message || e.error);
    }),
  ];
  cb.onStatus('ready');
  return {
    listen(h) {
      hints = h;
      ExpoSpeechRecognitionModule.abort(); // 'end' la riavvia con i nuovi suggerimenti
      start();
    },
    pause() {
      hints = null;
      ExpoSpeechRecognitionModule.abort();
      cb.onStatus('ready');
    },
    close() {
      closed = true;
      hints = null;
      ExpoSpeechRecognitionModule.abort();
      subs.forEach((s) => s.remove());
      cb.onStatus('off');
    },
  };
}
