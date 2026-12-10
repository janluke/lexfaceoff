export type Outcome = 'riconosciuta' | 'digitata' | 'mancata' | 'saltata';
export type Mode = 'ristretto' | 'libero';

export interface Attempt {
  engine: string;
  mode: Mode;
  word: string;
  outcome: Outcome;
  /** Ultimo testo capito dal riconoscitore. */
  heard: string;
  /** Tutto ciò che il riconoscitore ha capito durante il round (risultati finali). */
  heardAll: string[];
  candidates: number;
  revealedLetters: number;
  /** ms dalla comparsa della definizione al riconoscimento. */
  msToMatch: number | null;
  /** ms dalla fine del parlato (stimata) al riconoscimento; 0 se riconosciuta mentre parlavi. */
  msAfterSpeech: number | null;
  /** ms dall'inizio del parlato al riconoscimento. */
  msFromSpeechStart: number | null;
}

export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))]!;
}

export function summarize(attempts: Attempt[], mode: Mode) {
  const a = attempts.filter((x) => x.mode === mode && x.outcome !== 'saltata' && x.outcome !== 'digitata');
  const ok = a.filter((x) => x.outcome === 'riconosciuta');
  const delays = ok.map((x) => x.msAfterSpeech ?? 0);
  return {
    tried: a.length,
    recognized: ok.length,
    rate: a.length ? ok.length / a.length : null,
    p50: percentile(delays, 50),
    p90: percentile(delays, 90),
  };
}

export function toCsv(attempts: Attempt[], device: string): string {
  const header = ['dispositivo', 'motore', 'modalita', 'parola', 'esito', 'capito', 'capito_tutto', 'candidati', 'lettere_rivelate', 'ms_al_match', 'ms_dopo_parlato', 'ms_da_inizio_parlato'];
  const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = attempts.map((a) => [device, a.engine, a.mode, a.word, a.outcome, a.heard, a.heardAll.join(' | '), a.candidates, a.revealedLetters, a.msToMatch, a.msAfterSpeech, a.msFromSpeechStart].map(esc).join(','));
  return [header.join(','), ...rows].join('\n');
}
