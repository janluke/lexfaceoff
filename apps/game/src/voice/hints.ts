import { findCandidates, maskWord, normalizeWord, type GameQuiz, type LexiconEntry } from '@lexfaceoff/game-core';

/**
 * Parole da suggerire al riconoscitore: tutte quelle compatibili con ciò che il giocatore
 * vede all'inizio (lunghezza e prima lettera), più la soluzione e le sue varianti,
 * così il riconoscitore può capirla anche se non è nel lessico.
 */
export function hintsFor(lexicon: readonly LexiconEntry[], quiz: GameQuiz, limit: number): string[] {
  const len = normalizeWord(quiz.word).length;
  const words = findCandidates(lexicon, len, maskWord(quiz.word, new Set([0])), limit).map((e) => e.word);
  for (const w of [quiz.word, ...(quiz.accepted ?? [])]) if (!words.includes(w)) words.unshift(w);
  return words;
}

export function toLexicon(raw: [string, number][]): LexiconEntry[] {
  return raw.map(([word, freq]) => ({ word, freq }));
}
