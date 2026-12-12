/**
 * Flags answers that come systematically faster than the quiz difficulty allows (design doc,
 * "Cosa riduce il cheating"). Accounts with repeated flagged games leave ranked matchmaking.
 * Thresholds are parameters, to be tuned on real games.
 */

export const SUSPICION = {
  /**
   * Minimum plausible time from when the clue appears to a correct answer, by quiz level (1–5),
   * with only the first letter visible: the clue has to be read before answering.
   */
  minMsByLevel: [0, 1500, 1800, 2100, 2400, 2700] as readonly number[],
  /** Letters visible at most for an answer to count as "too fast" (1 = only the first letter). */
  maxRevealed: 1,
  /** A game is judged only with at least this many words solved. */
  minSolved: 5,
  /** A game is suspicious when at least this share of its solved words came too fast. */
  fastShare: 0.5,
  /** Suspicious games within `windowDays` that take an account out of ranked matchmaking. */
  flaggedGames: 2,
  windowDays: 30,
};

/** One solved or missed word of a server-run game, as the server measured it. */
export interface TimedWord {
  level: number;
  outcome: 'solved' | 'timeout';
  /** From the clue appearing to the answer, reading time included. */
  sinceShownMs: number;
  /** Letters visible at the answer. */
  revealed: number;
}

export function tooFast(w: TimedWord, rules = SUSPICION): boolean {
  const min = rules.minMsByLevel[Math.min(Math.max(Math.round(w.level), 1), rules.minMsByLevel.length - 1)]!;
  return w.outcome === 'solved' && w.revealed <= rules.maxRevealed && w.sinceShownMs < min;
}

export function judgeGame(words: readonly TimedWord[], rules = SUSPICION): { solved: number; fast: number; suspicious: boolean } {
  const solved = words.filter((w) => w.outcome === 'solved').length;
  const fast = words.filter((w) => tooFast(w, rules)).length;
  return { solved, fast, suspicious: solved >= rules.minSolved && fast / solved >= rules.fastShare };
}
