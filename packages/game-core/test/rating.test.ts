import { describe, expect, it } from 'vitest';
import {
  asyncRatingWindow, curveForRating, duelOutcome, expectedScore, liveRatingWindow, MIN_RATING, pairQueue, ratingDeltas,
} from '../src';

describe('duelOutcome', () => {
  it('compares solved words first, then time left at the last solve', () => {
    expect(duelOutcome({ solved: 5, tiebreakMs: 0 }, { solved: 4, tiebreakMs: 50_000 })).toBe(1);
    expect(duelOutcome({ solved: 4, tiebreakMs: 1000 }, { solved: 4, tiebreakMs: 2000 })).toBe(0);
    expect(duelOutcome({ solved: 4, tiebreakMs: 1000 }, { solved: 4, tiebreakMs: 1000 })).toBe(0.5);
  });
  it('gives the win to whoever did not abandon, and discards the duel if both did', () => {
    expect(duelOutcome({ solved: 9, tiebreakMs: 0, abandoned: true }, { solved: 1, tiebreakMs: 0 })).toBe(0);
    expect(duelOutcome({ solved: 0, tiebreakMs: 0 }, { solved: 5, tiebreakMs: 0, abandoned: true })).toBe(1);
    expect(duelOutcome({ solved: 3, tiebreakMs: 0, abandoned: true }, { solved: 3, tiebreakMs: 0, abandoned: true })).toBeNull();
  });
});

describe('ratingDeltas', () => {
  it('is zero-sum and gives K/2 for a win between equals', () => {
    expect(ratingDeltas(1200, 1200, 1)).toEqual([16, -16]);
    expect(ratingDeltas(1200, 1200, 0.5)).toEqual([0, -0]);
    const [a, b] = ratingDeltas(1500, 1100, 0);
    expect(a + b).toBe(0);
    expect(a).toBeLessThan(-16);
  });
  it('rewards upsets more than expected wins', () => {
    expect(ratingDeltas(1000, 1400, 1)[0]).toBeGreaterThan(ratingDeltas(1400, 1000, 1)[0]);
    expect(expectedScore(1400, 1000)).toBeGreaterThan(0.9);
  });
  it('never goes below the floor', () => {
    const [d, e] = ratingDeltas(MIN_RATING + 3, MIN_RATING + 3, 0);
    expect(MIN_RATING + 3 + d).toBe(MIN_RATING);
    expect(e).toBe(3);
  });
});

describe('windows and curves', () => {
  it('widens with waiting time', () => {
    expect(liveRatingWindow(0)).toBe(100);
    expect(liveRatingWindow(20_000)).toBe(300);
    expect(liveRatingWindow(10 * 60_000)).toBe(1000);
    expect(asyncRatingWindow(0)).toBe(150);
    expect(asyncRatingWindow(9 * 60_000)).toBe(150);
    expect(asyncRatingWindow(25 * 60_000)).toBe(450);
    expect(asyncRatingWindow(60 * 60_000)).toBe(Infinity);
  });
  it('maps rating to word difficulty', () => {
    expect(curveForRating(900)).toBe('facile');
    expect(curveForRating(1200)).toBe('progressiva');
    expect(curveForRating(1500)).toBe('difficile');
  });
});

describe('pairQueue', () => {
  const now = 100_000;
  it('pairs the closest ratings within the window', () => {
    const pairs = pairQueue([
      { uid: 'a', rating: 1200, since: now },
      { uid: 'b', rating: 1500, since: now },
      { uid: 'c', rating: 1250, since: now },
    ], now);
    expect(pairs.map((p) => p.map((e) => e.uid))).toEqual([['a', 'c']]);
  });
  it('accepts wider gaps after waiting', () => {
    const q = [{ uid: 'a', rating: 1200, since: now }, { uid: 'b', rating: 1700, since: now }];
    expect(pairQueue(q, now)).toHaveLength(0);
    expect(pairQueue(q, now + 60_000)).toHaveLength(1);
  });
  it('never pairs blocked players', () => {
    expect(pairQueue([
      { uid: 'a', rating: 1200, since: now, avoid: ['b'] },
      { uid: 'b', rating: 1200, since: now },
    ], now)).toHaveLength(0);
  });
});
