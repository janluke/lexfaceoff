import { normalizeWord } from './normalize';

export interface MatchOptions {
  /** Variants accepted besides the main answer. */
  accepted?: readonly string[];
}

/**
 * True if the given answer matches the solution (or an accepted variant).
 * The match is exact apart from case and accents: a different ending
 * (carrozziere for carrozzeria, nasi for naso) is a wrong answer.
 */
export function isCorrect(given: string, answer: string, opts: MatchOptions = {}): boolean {
  const g = normalizeWord(given);
  if (!g) return false;
  return [answer, ...(opts.accepted ?? [])].some((w) => normalizeWord(w) === g);
}

/**
 * Looks for the answer in a recognized text, which may hold several words (e.g. "ehm pasticcino").
 * As in the 2019 prototype, the words joined together are checked too, so a word split by the
 * recognizer ("porta voce") or spelled letter by letter still counts. An answer said with its
 * article counts as well: "la gioconda" (separate word) and "l'aquila" (elided article).
 * Returns the matching text.
 */
export function findAnswerInTranscript(transcript: string, answer: string, opts: MatchOptions = {}): string | null {
  const tokens = transcript.split(/\s+/).filter(Boolean);
  for (const token of tokens) {
    if (isCorrect(token, answer, opts)) return token;
    // Elided article or preposition: "l'aquila", "dell'arte" (also with the typographic apostrophe).
    const afterApostrophe = token.split(/['’]/).pop()!;
    if (afterApostrophe !== token && isCorrect(afterApostrophe, answer, opts)) return afterApostrophe;
  }
  const joined = tokens.join('');
  return tokens.length > 1 && isCorrect(joined, answer, opts) ? joined : null;
}
