import {
  findCandidates, maskWord, nearWordsFor, normalizeWord, type GameQuiz, type LexiconEntry, type NearWords,
} from '@lexfaceoff/game-core';

/**
 * Parole da suggerire al riconoscitore: tutte quelle compatibili con ciò che il giocatore
 * vede all'inizio (lunghezza e prima lettera), più la soluzione e le sue varianti,
 * così il riconoscitore può capirla anche se non è nel lessico.
 * Aggiunge anche le parole quasi uguali alla soluzione (carrozziere per carrozzeria):
 * senza di loro Vosk, che sceglie solo tra le parole della lista, forzerebbe una variante
 * sbagliata sulla soluzione e la darebbe per giusta.
 */
export function hintsFor(lexicon: readonly LexiconEntry[], near: NearWords, quiz: GameQuiz, limit: number): string[] {
  const len = normalizeWord(quiz.word).length;
  const words = findCandidates(lexicon, len, maskWord(quiz.word, new Set([0])), limit).map((e) => e.word);
  const seen = new Set(words);
  for (const w of nearWordsFor(near, quiz.word)) if (!seen.has(w)) { seen.add(w); words.push(w); }
  for (const w of [quiz.word, ...(quiz.accepted ?? [])]) if (!seen.has(w)) { seen.add(w); words.unshift(w); }
  return words;
}

export function toLexicon(raw: [string, number][]): LexiconEntry[] {
  return raw.map(([word, freq]) => ({ word, freq }));
}
