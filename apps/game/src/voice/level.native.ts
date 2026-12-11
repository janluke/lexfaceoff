import { useEffect, useState } from 'react';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';

/**
 * Live microphone level, 0..1, to try the microphone before a duel (Android: the system recognizer's
 * volume events; nothing is transcribed or kept). Runs only while `enabled`.
 */
export function useMicLevel(enabled: boolean): { level: number; error: boolean } {
  const [level, setLevel] = useState(0);
  const [error, setError] = useState(false);
  useSpeechRecognitionEvent('volumechange', (e) => {
    // value goes from -2 (silence) to 10 (loud).
    if (enabled) setLevel(Math.min(1, Math.max(0, (e.value + 2) / 12)));
  });
  useSpeechRecognitionEvent('error', () => {
    if (enabled) setError(true);
  });
  useEffect(() => {
    if (!enabled) return;
    setError(false);
    ExpoSpeechRecognitionModule.start({
      lang: 'it-IT',
      interimResults: false,
      continuous: true,
      volumeChangeEventOptions: { enabled: true, intervalMillis: 80 },
    });
    return () => {
      ExpoSpeechRecognitionModule.abort();
      setLevel(0);
    };
  }, [enabled]);
  return { level, error };
}
