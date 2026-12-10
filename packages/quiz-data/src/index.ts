/**
 * Archivio dei quiz distribuito con il gioco (generato da scripts/build-quiz-data.mjs).
 * Formato compatto: [id, parola, definizione, livello].
 */
import type { GameQuiz } from '@lexfaceoff/game-core';
import raw from '../quizzes-it.json';

export type Lang = 'it';
type Row = [string, string, string, number];

const cache = new Map<Lang, GameQuiz[]>();

export function getQuizzes(lang: Lang = 'it'): GameQuiz[] {
  let list = cache.get(lang);
  if (!list) {
    list = (raw as Row[]).map(([id, word, clue, level]) => ({ id, word, clue, level }));
    cache.set(lang, list);
  }
  return list;
}

/** Parte finale dell'id (un hash): non rivela la parola, utile nei link di sfida. */
export const shortId = (id: string) => id.slice(id.lastIndexOf('-') + 1);

export function quizzesByShortIds(ids: readonly string[], lang: Lang = 'it'): GameQuiz[] {
  const map = new Map(getQuizzes(lang).map((q) => [shortId(q.id), q]));
  return ids.map((s) => map.get(s)).filter((q): q is GameQuiz => !!q);
}
