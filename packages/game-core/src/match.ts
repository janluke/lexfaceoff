import { levenshtein, normalizeWord } from './normalize';

export interface MatchOptions {
  /** Varianti accettate oltre alla risposta principale. */
  accepted?: readonly string[];
  /** Tolleranza: 1 errore ammesso sulle parole di almeno questa lunghezza. */
  fuzzyMinLength?: number;
}

/** Vero se la risposta data corrisponde alla soluzione. */
export function isCorrect(given: string, answer: string, opts: MatchOptions = {}): boolean {
  const g = normalizeWord(given);
  if (!g) return false;
  const targets = [answer, ...(opts.accepted ?? [])].map((w) => normalizeWord(w));
  const fuzzyMin = opts.fuzzyMinLength ?? 8;
  return targets.some((t) => g === t || (t.length >= fuzzyMin && g.length === t.length && levenshtein(g, t) <= 1));
}

/**
 * Cerca la soluzione dentro un testo riconosciuto (che può contenere più parole,
 * es. "ehm pasticcino"). Restituisce la parola che ha fatto scattare il match.
 */
export function findAnswerInTranscript(transcript: string, answer: string, opts: MatchOptions = {}): string | null {
  for (const token of transcript.split(/\s+/)) {
    if (isCorrect(token, answer, opts)) return token;
  }
  return null;
}
