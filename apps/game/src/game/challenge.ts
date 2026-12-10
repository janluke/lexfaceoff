import { Platform } from 'react-native';
import type { Curve, MatchState, Score } from '@lexfaceoff/game-core';
import { playerScore } from '@lexfaceoff/game-core';
import { shortId } from '@lexfaceoff/quiz-data';

/**
 * Sfida asincrona senza server: il link contiene le parole della partita (come hash),
 * il nome e il punteggio di chi sfida. Chi lo apre gioca le stesse parole nello stesso ordine.
 */
export interface Challenge {
  seed: number;
  curve: Curve;
  name: string;
  score: Score;
  /** Id brevi delle parole, nell'ordine in cui sono uscite. */
  ids: string[];
}

const CURVES: Curve[] = ['facile', 'progressiva', 'difficile'];

export function challengeFromMatch(s: MatchState, curve: Curve, player = 0): Challenge {
  const p = s.players[player]!;
  return { seed: s.seed, curve, name: p.name, score: playerScore(p), ids: p.results.map((r) => shortId(r.quizId)) };
}

export function webBaseUrl(): string {
  if (Platform.OS === 'web' && typeof location !== 'undefined') return location.origin + location.pathname;
  return process.env.EXPO_PUBLIC_WEB_URL ?? 'https://lexfaceoff.pages.dev/';
}

export function challengeUrl(c: Challenge): string {
  const q = new URLSearchParams({
    s: String(c.seed), c: c.curve, n: c.name, w: String(c.score.solved), t: String(Math.round(c.score.tiebreakMs)), q: c.ids.join('.'),
  });
  return `${webBaseUrl()}?${q}`;
}

export function parseChallenge(search: string): Challenge | null {
  const q = new URLSearchParams(search);
  const seed = Number(q.get('s'));
  const curve = q.get('c') as Curve;
  if (!q.get('q') || !Number.isFinite(seed) || !CURVES.includes(curve)) return null;
  return {
    seed, curve, name: (q.get('n') ?? '?').slice(0, 24),
    score: { solved: Number(q.get('w')) || 0, tiebreakMs: Number(q.get('t')) || 0, passed: 0, wrong: 0 },
    ids: q.get('q')!.split('.').filter(Boolean).slice(0, 60),
  };
}
