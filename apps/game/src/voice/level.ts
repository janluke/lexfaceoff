import { useEffect, useState } from 'react';

/** How often the level is published (ms): enough for a smooth meter, cheap on re-renders. */
const FRAME_MS = 80;

/**
 * Live microphone level, 0..1, to try the microphone before a duel (browser: Web Audio analyser).
 * Opens its own capture only while `enabled` and closes it afterwards.
 */
export function useMicLevel(enabled: boolean): { level: number; error: boolean } {
  const [level, setLevel] = useState(0);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!enabled || typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) return;
    let stop = false;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      } catch {
        if (!stop) setError(true);
        return;
      }
      if (stop) return stream.getTracks().forEach((t) => t.stop());
      setError(false);
      ctx = new AudioContext();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(analyser);
      const data = new Float32Array(analyser.fftSize);
      let smooth = 0;
      timer = setInterval(() => {
        analyser.getFloatTimeDomainData(data);
        let sum = 0;
        for (const v of data) sum += v * v;
        const rms = Math.sqrt(sum / data.length);
        // Speech sits around 0.02–0.2 RMS: a log scale makes quiet voices visible too.
        const db = 20 * Math.log10(Math.max(rms, 1e-5));
        const target = Math.min(1, Math.max(0, (db + 55) / 40));
        smooth = target > smooth ? target : smooth * 0.8 + target * 0.2;
        setLevel(smooth);
      }, FRAME_MS);
    })();
    return () => {
      stop = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
      void ctx?.close();
      setLevel(0);
    };
  }, [enabled]);
  return { level, error };
}
