/**
 * Player level (Elo) and online pairing rules. Pure logic, shared by server and client.
 * Only asynchronous duels on the same words ("in differita") change the rating.
 */
import type { Curve } from './deck';

export const DEFAULT_RATING = 1200;
/** Rating change factor: a win against an equal opponent is worth K/2 points. */
export const RATING_K = 32;
export const MIN_RATING = 100;

/** Result of one player's game on the shared words. */
export interface DuelScore {
  solved: number;
  tiebreakMs: number;
  /** The player left the game (quit, or never sent it): they lose whatever their words. */
  abandoned?: boolean;
}

/**
 * 1 if `a` wins, 0 if `b` wins, 0.5 on a perfect tie (same words, same time left at the last solve).
 * Whoever abandoned loses; null when both abandoned (the duel is discarded).
 */
export function duelOutcome(a: DuelScore, b: DuelScore): 0 | 0.5 | 1 | null {
  if (a.abandoned || b.abandoned) return a.abandoned && b.abandoned ? null : a.abandoned ? 0 : 1;
  if (a.solved !== b.solved) return a.solved > b.solved ? 1 : 0;
  if (a.tiebreakMs !== b.tiebreakMs) return a.tiebreakMs > b.tiebreakMs ? 1 : 0;
  return 0.5;
}

/** Expected score of `a` against `b`. */
export function expectedScore(a: number, b: number): number {
  return 1 / (1 + 10 ** ((b - a) / 400));
}

/** Rating changes for both players, given the score of `a` (1, 0.5 or 0). Zero-sum. */
export function ratingDeltas(a: number, b: number, scoreA: 0 | 0.5 | 1, k = RATING_K): [number, number] {
  let d = Math.round(k * (scoreA - expectedScore(a, b)));
  // Never push anyone below the floor; keep the exchange symmetric.
  if (a + d < MIN_RATING) d = MIN_RATING - a;
  if (b - d < MIN_RATING) d = b - MIN_RATING;
  return [d, -d];
}

/** Word difficulty for online games, following the level of the players. */
export function curveForRating(rating: number): Curve {
  if (rating < 1100) return 'facile';
  if (rating < 1350) return 'progressiva';
  return 'difficile';
}

/** Largest rating gap accepted for a live pairing after waiting `waitMs`: widens every few seconds. */
export function liveRatingWindow(waitMs: number): number {
  return Math.min(1000, 100 + 50 * Math.floor(Math.max(0, waitMs) / 5000));
}

/**
 * Largest rating gap accepted for an asynchronous pairing after waiting `waitMs` in the queue.
 * The level is only a priority: with few players the window opens up to anyone within an hour.
 */
export function asyncRatingWindow(waitMs: number): number {
  const steps = Math.floor(Math.max(0, waitMs) / ASYNC_WIDEN_MS);
  return waitMs >= ASYNC_ANYONE_MS ? Infinity : 150 + 150 * steps;
}
/**
 * Level ranges a player can require when looking for a random opponent in differita: only opponents within
 * ± this many points of their level (both players' conditions must hold). Without one, the window widens.
 */
export const ASYNC_RANGES = [100, 200, 400] as const;
export type AsyncRange = (typeof ASYNC_RANGES)[number];

/** Can two players in the async queue be paired? `range` null = automatic window, which widens with waiting. */
export function asyncCompatible(
  a: { rating: number; range: number | null; waitMs: number },
  b: { rating: number; range: number | null; waitMs: number },
): boolean {
  const gap = Math.abs(a.rating - b.rating);
  const auto = asyncRatingWindow(Math.max(a.waitMs, b.waitMs));
  return gap <= (a.range ?? auto) && gap <= (b.range ?? auto);
}

/** The asynchronous window widens by 150 every this long... */
export const ASYNC_WIDEN_MS = 10 * 60_000;
/** ...and accepts anyone after this long. */
export const ASYNC_ANYONE_MS = 60 * 60_000;

export interface QueueEntry {
  uid: string;
  rating: number;
  since: number;
  /** Users this player must never be paired with (blocked either way). */
  avoid?: readonly string[];
}

/**
 * Live matchmaking: pairs waiting players, longest-waiting first, each with the closest
 * acceptable rating. The window is the wider of the two players' windows.
 */
export function pairQueue(entries: readonly QueueEntry[], now: number): [QueueEntry, QueueEntry][] {
  const waiting = [...entries].sort((x, y) => x.since - y.since);
  const taken = new Set<string>();
  const pairs: [QueueEntry, QueueEntry][] = [];
  for (const a of waiting) {
    if (taken.has(a.uid)) continue;
    let best: QueueEntry | null = null;
    for (const b of waiting) {
      if (b.uid === a.uid || taken.has(b.uid)) continue;
      if (a.avoid?.includes(b.uid) || b.avoid?.includes(a.uid)) continue;
      const gap = Math.abs(a.rating - b.rating);
      const window = Math.max(liveRatingWindow(now - a.since), liveRatingWindow(now - b.since));
      if (gap > window) continue;
      if (!best || gap < Math.abs(a.rating - best.rating)) best = b;
    }
    if (best) {
      taken.add(a.uid).add(best.uid);
      pairs.push([a, best]);
    }
  }
  return pairs;
}
