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

/**
 * Open vocabulary for Vosk in the browser: the `size` most common words of the lexicon, plus the
 * answer, its accepted variants and its close variants (near words).
 * Vosk only outputs words from its grammar, so a small candidate list made any similar-sounding word
 * come out as the answer. With a large, answer-independent vocabulary, what the player says is
 * recognized as itself, as with an open-vocabulary recognizer; the answer is always present, even if rare.
 */
export function openVocabularyFor(lexicon: readonly LexiconEntry[], near: NearWords, quiz: GameQuiz, size: number): string[] {
  const words = new Set<string>();
  for (const w of [quiz.word, ...(quiz.accepted ?? []), ...nearWordsFor(near, quiz.word)]) words.add(w.toLowerCase());
  for (let i = 0; i < lexicon.length && words.size < size; i++) words.add(lexicon[i]!.word);
  return [...words];
}

export function toLexicon(raw: [string, number][]): LexiconEntry[] {
  return raw.map(([word, freq]) => ({ word, freq }));
}
