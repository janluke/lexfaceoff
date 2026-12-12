/**
 * Controllo e punteggio di una partita da solo giocata sul dispositivo e mandata dal client, quando
 * diventa una sfida per gli amici ("Sfida un amico" dai risultati). Le partite in differita online
 * (duelli, sfide, tornei) invece si giocano sul server e non passano di qui (vedi run.ts).
 */
import type { WordOutcome } from './match-state';

export interface EntryWord {
  /** Id del quiz (completo: resta sul server). */
  q: string;
  outcome: WordOutcome;
  ms: number;
}

export const CHALLENGE_WORDS = 40;
const OUTCOMES: WordOutcome[] = ['solved', 'timeout'];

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
