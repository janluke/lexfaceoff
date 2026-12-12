// Speech recognition in the browser: the Web Speech API where the browser has it (Chrome, Edge, Safari),
// otherwise Vosk in WASM (Firefox). See webspeech.ts and vosk.ts.
import type { GameQuiz } from '@lexfaceoff/game-core';
import { MIC_DENIED, type MicPermission, type VoiceCallbacks, type VoiceSession } from './types';
import { openVosk, voskHintsForQuiz, voskHintsOpen, voskSupported } from './vosk';
import { installOffline, offlineState, openWebSpeech, webSpeechSupported, type OfflineVoiceState } from './webspeech';

export type { OfflineVoiceState };
/** State of the on-device recognizer (Chrome/Edge): offered in the settings as an alternative to the cloud one. */
export const offlineVoiceState = (): Promise<OfflineVoiceState> => offlineState();
export const installOfflineVoice = installOffline;

/** The player's choice in the settings: on-device recognizer instead of the browser's cloud one. */
let useOffline = false;
export function setOfflineVoice(enabled: boolean) {
  useOffline = enabled;
}

export const voiceSupported = webSpeechSupported || voskSupported;
/** Words to pass to listen(): only Vosk needs them (its vocabulary); the Web Speech API is open. */
export const hintsForQuiz = (q: GameQuiz) => (webSpeechSupported ? [] : voskHintsForQuiz(q));
/**
 * Candidates for online, where the client does not have the answer: a general vocabulary without it.
 * Web Speech is open and ignores them; Vosk gets common words only, so a rare online answer may slip,
 * which is acceptable (online defaults to Web Speech, and the server checks every attempt anyway).
 */
export const hintsOpen = () => (webSpeechSupported ? [] : voskHintsOpen());

const MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
};
/** Microphone opened by prepareMic before the match, reused by Vosk (so the browser doesn't ask again). */
let preparedStream: MediaStream | null = null;
let micDenied = false;

/**
 * Asks for microphone permission before the match (and its clock) starts.
 * Must be called from a user gesture (tap on "Play", "I'm ready"...).
 */
export async function prepareMic(): Promise<MicPermission> {
  if (!voiceSupported || !navigator.mediaDevices?.getUserMedia) return 'unsupported';
  if (preparedStream?.getAudioTracks().some((t) => t.readyState === 'live')) return 'granted';
  try {
    preparedStream = await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
    micDenied = false;
    return 'granted';
  } catch {
    preparedStream = null;
    micDenied = true; // even if the prompt was just dismissed: we don't ask again during the match
    return 'denied';
  }
}

/** Closes the prepared microphone if the match doesn't start (e.g. leaving the waiting room). */
export function releaseMic() {
  preparedStream?.getTracks().forEach((t) => t.stop());
  preparedStream = null;
}

async function takeStream(): Promise<MediaStream> {
  const live = preparedStream?.getAudioTracks().some((t) => t.readyState === 'live');
  const stream = live ? preparedStream! : await navigator.mediaDevices.getUserMedia(MIC_CONSTRAINTS);
  preparedStream = null;
  return stream;
}

export async function openVoice(cb: VoiceCallbacks): Promise<VoiceSession> {
  if (micDenied) {
    cb.onStatus('error', MIC_DENIED);
    throw new Error(MIC_DENIED);
  }
  if (webSpeechSupported) {
    // The permission is granted for the origin; the Web Speech API opens the microphone itself.
    releaseMic();
    return openWebSpeech(cb, useOffline);
  }
  return openVosk(cb, takeStream);
}
