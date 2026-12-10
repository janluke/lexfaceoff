import type { Difficulty } from './types';

const clamp = (x: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, x));

/**
 * Difficoltà lessicale iniziale, 0–1, da frequenza e lunghezza.
 * È solo un punto di partenza: andrà ricalibrata con i dati delle partite
 * (percentuale di risposte giuste e lettere rivelate prima della risposta).
 *
 * - Frequenza: Zipf 5,5 o più (parole comunissime) vale 0, Zipf 2 o meno vale 1.
 * - Vocabolario di base De Mauro: la rarità scende del 20%.
 * - Lunghezza: 4 lettere vale 0, 12 o più vale 1 (più caselle da riempire a voce e più lettere da attendere).
 */
export function lexicalDifficulty(zipf: number, length: number, deMauro: boolean): number {
  let rarity = clamp((5.5 - zipf) / 3.5);
  if (deMauro) rarity *= 0.8;
  const len = clamp((length - 4) / 8);
  return clamp(0.8 * rarity + 0.2 * len);
}

/** Livello 1–5 da un punteggio 0–1. */
export function levelFromScore(score: number): number {
  return Math.min(5, 1 + Math.floor(clamp(score) * 5));
}

/**
 * Difficoltà iniziale del quiz: 25% lessicale, 75% livello di Claude sulla definizione
 * (la definizione conta più della parola: anche una parola comune può essere difficile da trovare).
 * Se il risolutore alla cieca non ha dato la parola come prima risposta, +0,05.
 */
export function quizDifficulty(opts: {
  zipf: number;
  length: number;
  deMauro: boolean;
  clueRating?: number;
  solvedFirst?: boolean;
}): Difficulty {
  const lexical = lexicalDifficulty(opts.zipf, opts.length, opts.deMauro);
  let score = lexical;
  if (opts.clueRating !== undefined) score = 0.25 * lexical + 0.75 * clamp((opts.clueRating - 1) / 4);
  if (opts.solvedFirst === false) score = clamp(score + 0.05);
  const round = (x: number) => Math.round(x * 1000) / 1000;
  return {
    level: levelFromScore(score),
    score: round(score),
    lexical: round(lexical),
    ...(opts.clueRating !== undefined ? { clueRating: opts.clueRating } : {}),
  };
}
