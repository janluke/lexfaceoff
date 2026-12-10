import { normalizeWord } from './normalize';

export interface MatchOptions {
  /** Varianti accettate oltre alla risposta principale. */
  accepted?: readonly string[];
}

/**
 * Vero se la risposta data corrisponde alla soluzione (o a una variante accettata).
 * Il confronto è esatto, a parte maiuscole e accenti: una desinenza diversa
 * (carrozziere per carrozzeria, nasi per naso) è una risposta sbagliata.
 */
export function isCorrect(given: string, answer: string, opts: MatchOptions = {}): boolean {
  const g = normalizeWord(given);
  if (!g) return false;
  return [answer, ...(opts.accepted ?? [])].some((w) => normalizeWord(w) === g);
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
