/**
 * Sfide asincrone: controllo e punteggio della partita inviata dal client.
 * Il server non vede la partita in diretta, quindi verifica almeno che le parole siano
 * quelle della sfida, nell'ordine giusto, e che i tempi stiano nei 60 secondi.
 */
import type { WordOutcome } from './match-state';

export interface EntryWord {
  /** Id breve del quiz (vedi quiz-data shortId). */
  q: string;
  outcome: WordOutcome;
  ms: number;
}

export const CHALLENGE_WORDS = 40;
const OUTCOMES: WordOutcome[] = ['solved', 'passed', 'timeout'];

export function scoreEntry(words: unknown, expectedIds: readonly string[], playerTimeMs: number):
  { ok: true; solved: number; tiebreakMs: number; words: EntryWord[] } | { ok: false; error: string } {
  if (!Array.isArray(words) || words.length === 0 || words.length > 200) return { ok: false, error: 'words' };
  const clean: EntryWord[] = [];
  let total = 0;
  let solved = 0;
  let atLastSolve: number | null = null;
  for (let i = 0; i < words.length; i++) {
    const w = words[i] as Partial<EntryWord>;
    if (typeof w?.q !== 'string' || !OUTCOMES.includes(w.outcome as WordOutcome) || typeof w.ms !== 'number' || !(w.ms >= 0)) {
      return { ok: false, error: `word-${i}` };
    }
    if (i < expectedIds.length && w.q !== expectedIds[i]) return { ok: false, error: `order-${i}` };
    total += w.ms;
    if (w.outcome === 'solved') {
      solved++;
      atLastSolve = total;
    }
    clean.push({ q: w.q, outcome: w.outcome as WordOutcome, ms: Math.round(w.ms) });
  }
  if (total > playerTimeMs + 1000) return { ok: false, error: 'time' };
  const tiebreakMs = atLastSolve === null ? 0 : Math.max(0, Math.round(playerTimeMs - atLastSolve));
  return { ok: true, solved, tiebreakMs, words: clean };
}
