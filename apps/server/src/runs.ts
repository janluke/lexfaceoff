/**
 * Games in differita played on the server (see game-core run.ts and the SoloRun Durable Object).
 * Duels, challenges and tournament matches open a run here; the client gets only the run id and
 * plays it over a WebSocket, like the live duel. The run reports its result back with recordRun.
 */
import type { Pool } from 'pg';
import { SUSPICION, type Curve, type RunResult } from '@lexfaceoff/game-core';
import type { Env } from './env';
import type { User } from './challenges';
import { recordDuelRun } from './duels';
import { recordTournamentRun } from './tournaments';

export type RunKind = 'duel' | 'challenge' | 'tournament';

/** What the SoloRun needs to build the game: the fixed words (full ids), then the seeded deck. */
export interface RunInit {
  runId: string;
  userId: string;
  name: string;
  quizIds: string[];
  seed: number;
  curve: Curve;
}

/** Opens runs: the Durable Object is reached through this, so tests can replace it. */
export type RunOpener = (init: RunInit) => Promise<void>;

export const runOpener = (env: Env): RunOpener => async (init) => {
  const res = await env.SOLO_RUN.get(env.SOLO_RUN.idFromName(init.runId)).fetch('https://run/init', {
    method: 'POST', body: JSON.stringify(init),
  });
  if (!res.ok) throw new Error(`run init ${res.status}`);
};

function newRunId(): string {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(20)), (b) => a[b % a.length]).join('');
}

/** The player's run for this game, if they already opened one. */
export async function existingRun(db: Pool, userId: string, kind: RunKind, ref: string): Promise<{ id: string; finished: boolean } | null> {
  const { rows } = await db.query('SELECT id, finished_at FROM game_run WHERE user_id = $1 AND kind = $2 AND ref = $3', [userId, kind, ref]);
  return rows[0] ? { id: rows[0].id, finished: !!rows[0].finished_at } : null;
}

/**
 * Opens (or reopens, with `existing`) the player's run for a game. The words go to the Durable Object
 * only; the reply to the client carries the run id. Reopening an existing run is harmless: the
 * Durable Object keeps the game it has.
 */
export async function openRun(db: Pool, open: RunOpener, user: User, kind: RunKind, ref: string,
  deck: { quizIds: string[]; seed: number; curve: Curve }, existing?: string): Promise<string> {
  let id = existing;
  if (!id) {
    const ins = await db.query(
      `INSERT INTO game_run (id, user_id, kind, ref) VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id, kind, ref) DO NOTHING RETURNING id`, [newRunId(), user.id, kind, ref]);
    id = ins.rows[0]?.id ?? (await existingRun(db, user.id, kind, ref))!.id;
  }
  await open({ runId: id!, userId: user.id, name: user.name, quizIds: deck.quizIds, seed: deck.seed, curve: deck.curve });
  return id!;
}

/** Who owns a run (the WebSocket is only for them). */
export async function runOwner(db: Pool, runId: string): Promise<string | null> {
  const { rows } = await db.query('SELECT user_id FROM game_run WHERE id = $1', [runId]);
  return rows[0]?.user_id ?? null;
}

/**
 * Stores the result of a finished run where it belongs (duel side, challenge leaderboard,
 * tournament match) and flags it if its answers came too fast. Idempotent: returns true once
 * stored, so the run can retry on errors.
 */
export async function recordRun(db: Pool, runId: string, r: RunResult): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT g.*, u.name FROM game_run g JOIN "user" u ON u.id = g.user_id WHERE g.id = $1`, [runId]);
  const run = rows[0];
  if (!run || run.finished_at) return true;
  const user: User = { id: run.user_id, name: run.name };
  const entry = { solved: r.score.solved, tiebreakMs: Math.round(r.score.tiebreakMs), words: r.words, abandoned: r.abandoned };
  if (run.kind === 'duel') await recordDuelRun(db, user, run.ref, entry);
  else if (run.kind === 'challenge') {
    await db.query(
      `INSERT INTO challenge_entry (challenge_id, user_id, name, solved, tiebreak_ms, words)
       VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
      [run.ref, user.id, user.name.slice(0, 20), entry.solved, entry.tiebreakMs, JSON.stringify(entry.words)]);
  } else {
    const [tournamentId, matchId] = String(run.ref).split('/');
    await recordTournamentRun(db, user, tournamentId!, matchId!, entry);
  }
  if (r.judged.suspicious) {
    await db.query(
      `INSERT INTO suspect_game (run_id, user_id, solved, fast) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
      [runId, user.id, r.judged.solved, r.judged.fast]);
  }
  await db.query('UPDATE game_run SET finished_at = now() WHERE id = $1', [runId]);
  return true;
}

/** Repeated games with answers faster than the difficulty allows: out of ranked matchmaking. */
export async function rankedExcluded(db: Pool, userId: string): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT count(*)::int AS n FROM suspect_game
     WHERE user_id = $1 AND created_at > now() - make_interval(days => $2)`, [userId, SUSPICION.windowDays]);
  return rows[0].n >= SUSPICION.flaggedGames;
}
