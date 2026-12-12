/**
 * Asynchronous 1-on-1 duels ("in differita") and the player level (Elo).
 *
 * Both players get the same words and play whenever they want. Each game is played on the server
 * (runs.ts): the client never gets the words; once both have played, the ratings change. A random duel is created by
 * the first player and offered to the next player of a similar level; a friend duel names the
 * opponent from the start.
 */
import type { Pool, PoolClient } from 'pg';
import {
  ASYNC_RANGES, asyncCompatible, buildDeck, CHALLENGE_WORDS, curveForRating, DEFAULT_MATCH_RULES, DEFAULT_RATING,
  duelOutcome, ratingDeltas, type Curve,
} from '@lexfaceoff/game-core';
import { getQuizzes, quizzesByIds } from '@lexfaceoff/quiz-data';
import type { User } from './challenges';
import { existingRun, openRun, rankedExcluded, type RunOpener } from './runs';

/** A game whose words were sent but whose result never arrived is abandoned after this time. */
export const ABANDON_MS = DEFAULT_MATCH_RULES.playerTimeMs + 15 * 60_000;
/**
 * Time to play an open duel. Friend duel: the friend has this long after the creator played, else it expires.
 * Random duel (from pairing): whoever hasn't played by then loses if the other has played; if neither has, it expires.
 */
export const DUEL_EXPIRY_MS = 7 * 24 * 3_600_000;
/** A challenge to a chosen player waits this long for an answer, then expires. */
export const CHALLENGE_ANSWER_MS = 24 * 3_600_000;
/** Challenges you can have waiting for an answer at the same time (anti-spam). */
export const MAX_PENDING_CHALLENGES = 5;

type Kind = 'random' | 'friend' | 'challenge';
type Res = { status: number; body: unknown };

interface DuelRow {
  id: string; kind: Kind; status: string; curve: string; seed: string | number; quiz_ids: string[];
  player_a: string; player_b: string | null; a_rating: number;
  a_started_at: Date | null; b_started_at: Date | null;
  a_solved: number | null; a_tiebreak_ms: number | null; a_words: unknown; a_finished_at: Date | null;
  b_solved: number | null; b_tiebreak_ms: number | null; b_words: unknown; b_finished_at: Date | null;
  a_abandoned: boolean; b_abandoned: boolean; cancelled_by: string | null;
  a_delta: number | null; b_delta: number | null; created_at: Date; finished_at: Date | null;
}

function newId(): string {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => a[b % a.length]).join('');
}

async function tx<T>(db: Pool, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

export interface Rating { rating: number; games: number; wins: number; draws: number; losses: number }

export async function getRating(db: Pool | PoolClient, userId: string): Promise<Rating> {
  const { rows } = await db.query('SELECT rating, games, wins, draws, losses FROM player_rating WHERE user_id = $1', [userId]);
  return rows[0] ?? { rating: DEFAULT_RATING, games: 0, wins: 0, draws: 0, losses: 0 };
}

function newWords(rating: number) {
  const curve = curveForRating(rating);
  const seed = crypto.getRandomValues(new Uint32Array(1))[0]! >>> 1;
  const deck = buildDeck(getQuizzes('it'), seed, curve);
  // Full ids: they stay on the server (they contain the word).
  return { curve, seed, quizIds: Array.from({ length: CHALLENGE_WORDS }, (_, i) => deck(i).id) };
}

async function userName(db: Pool | PoolClient, id: string): Promise<string> {
  const { rows } = await db.query('SELECT name FROM "user" WHERE id = $1', [id]);
  return rows[0]?.name ?? '';
}

/**
 * "Avversario casuale, in differita": joins the queue of players looking for an opponent and is paired
 * right away if someone suitable is waiting (closest level first, the accepted gap widens with waiting
 * time, unless the player asked for a fixed `range`). Choosing a random opponent accepts whoever is paired:
 * nobody plays before knowing who they face, and the paired duel lands in "Da giocare" for both.
 * `onPaired` is told about the other player, who may be waiting with the app open.
 */
export async function startRandomDuel(db: Pool, user: User, range: unknown, onPaired?: (otherId: string) => void): Promise<Res> {
  if (range !== undefined && range !== null && !(ASYNC_RANGES as readonly unknown[]).includes(range)) {
    return { status: 400, body: { error: 'bad-request' } };
  }
  await settleStale(db, user.id);
  // Answers systematically too fast for the difficulty: out of ranked matchmaking.
  if (await rankedExcluded(db, user.id)) return { status: 403, body: { error: 'ranked-excluded' } };
  const me = await getRating(db, user.id);
  await db.query(
    `INSERT INTO duel_seek (user_id, rating, range) VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE SET rating = EXCLUDED.rating, range = EXCLUDED.range`,
    [user.id, me.rating, range ?? null]);
  const paired = await pairSeek(db, user.id);
  if (paired) {
    onPaired?.(paired.other);
    return { status: 200, body: { status: 'paired', id: paired.id } };
  }
  return { status: 200, body: { status: 'searching', seeking: await seekOf(db, user.id) } };
}

/** Leaves the queue ("Annulla"). */
export async function cancelSeek(db: Pool, user: User): Promise<Res> {
  await db.query('DELETE FROM duel_seek WHERE user_id = $1', [user.id]);
  return { status: 200, body: { ok: true } };
}

/** Waiting in the queue: since when, at which level, with which range (null = automatic). */
async function seekOf(db: Pool | PoolClient, userId: string): Promise<{ since: string; rating: number; range: number | null } | null> {
  const { rows } = await db.query('SELECT created_at, rating, range FROM duel_seek WHERE user_id = $1', [userId]);
  return rows[0] ? { since: (rows[0].created_at as Date).toISOString(), rating: rows[0].rating, range: rows[0].range } : null;
}

/**
 * Pairs the waiting player `userId` with another one in the queue, if any is acceptable (asyncCompatible:
 * each player's range, or the automatic window of whichever has waited longer); the closest level first. Creates the duel (nobody has played yet) and empties both
 * seats. Pairings are serialized with an advisory lock so two players can't both end up waiting.
 */
async function pairSeek(db: Pool, userId: string): Promise<{ id: string; other: string } | null> {
  return tx(db, async (c) => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext('duel_seek'))`);
    const mine = await c.query('SELECT rating, range, created_at FROM duel_seek WHERE user_id = $1', [userId]);
    const me = mine.rows[0];
    if (!me) return null;
    const { rows } = await c.query(
      `SELECT s.user_id, s.rating, s.range, s.created_at FROM duel_seek s
       WHERE s.user_id <> $1
         AND NOT EXISTS (SELECT 1 FROM block WHERE (blocker = $1 AND blocked = s.user_id) OR (blocker = s.user_id AND blocked = $1))
       ORDER BY abs(s.rating - $2), s.created_at LIMIT 50`, [userId, me.rating]);
    const now = Date.now();
    const waited = (t: Date) => now - t.getTime();
    const pick = rows.find((r) => asyncCompatible(
      { rating: me.rating, range: me.range, waitMs: waited(me.created_at) },
      { rating: r.rating, range: r.range, waitMs: waited(r.created_at) }));
    if (!pick) return null;
    await c.query('DELETE FROM duel_seek WHERE user_id = ANY($1)', [[userId, pick.user_id]]);
    // The one who waited longer is player A; the words follow the level of both.
    const [a, b] = pick.created_at <= me.created_at ? [pick, { user_id: userId, rating: me.rating }] : [{ user_id: userId, rating: me.rating }, pick];
    const w = newWords(Math.round((a.rating + b.rating) / 2));
    const id = newId();
    await c.query(
      `INSERT INTO duel (id, kind, curve, seed, quiz_ids, player_a, player_b, a_rating)
       VALUES ($1, 'random', $2, $3, $4, $5, $6, $7)`, [id, w.curve, w.seed, w.quizIds, a.user_id, b.user_id, a.rating]);
    return { id, other: pick.user_id as string };
  });
}

/** Retries the pairing of a player who is still waiting (when they look at their duels). */
export async function retrySeek(db: Pool, userId: string): Promise<string | null> {
  if (!(await seekOf(db, userId))) return null;
  if (await rankedExcluded(db, userId)) {
    await db.query('DELETE FROM duel_seek WHERE user_id = $1', [userId]);
    return null;
  }
  return (await pairSeek(db, userId))?.other ?? null;
}

/** "Duello con amico, in differita": the creator plays now, the friend whenever they want. */
export async function startFriendDuel(db: Pool, open: RunOpener, user: User, friendId: unknown): Promise<Res> {
  if (typeof friendId !== 'string' || friendId === user.id) return { status: 400, body: { error: 'bad-request' } };
  const [a, b] = user.id < friendId ? [user.id, friendId] : [friendId, user.id];
  const f = await db.query(
    `SELECT 1 FROM friendship WHERE user_a = $1 AND user_b = $2 AND status = 'accepted'
       AND NOT EXISTS (SELECT 1 FROM block WHERE (blocker = $1 AND blocked = $2) OR (blocker = $2 AND blocked = $1))`, [a, b]);
  if (!f.rowCount) return { status: 403, body: { error: 'not-friends' } };
  const me = await getRating(db, user.id);
  const them = await getRating(db, friendId);
  // Words follow the level of both players.
  const w = newWords(Math.round((me.rating + them.rating) / 2));
  const id = newId();
  await db.query(
    `INSERT INTO duel (id, kind, curve, seed, quiz_ids, player_a, player_b, a_rating, a_started_at)
     VALUES ($1, 'friend', $2, $3, $4, $5, $6, $7, now())`, [id, w.curve, w.seed, w.quizIds, user.id, friendId, me.rating]);
  const runId = await openRun(db, open, user, 'duel', id, w);
  return {
    status: 200,
    body: { id, kind: 'friend', curve: w.curve, runId, opponent: { id: friendId, name: await userName(db, friendId), rating: them.rating } },
  };
}

/**
 * "Sfida un giocatore", in differita: a proposal to a chosen player (friend or not). Nobody plays until they
 * accept; then it works like a paired random duel (both play in any order, it counts for the level).
 * `onSent` is told about the challenged player.
 */
export async function startChallenge(db: Pool, user: User, to: unknown, onSent?: (otherId: string) => void): Promise<Res> {
  if (typeof to !== 'string' || to === user.id) return { status: 400, body: { error: 'bad-request' } };
  const ok = await db.query(
    `SELECT 1 FROM "user" u WHERE u.id = $2
       AND NOT EXISTS (SELECT 1 FROM block WHERE (blocker = $1 AND blocked = $2) OR (blocker = $2 AND blocked = $1))`, [user.id, to]);
  if (!ok.rowCount) return { status: 404, body: { error: 'not-found' } };
  await settleStale(db, user.id);
  const pending = await db.query(
    `SELECT player_b FROM duel WHERE player_a = $1 AND kind = 'challenge' AND status = 'proposed'`, [user.id]);
  if (pending.rows.some((r) => r.player_b === to)) return { status: 409, body: { error: 'already-challenged' } };
  if (pending.rowCount! >= MAX_PENDING_CHALLENGES) return { status: 429, body: { error: 'too-many' } };
  const me = await getRating(db, user.id);
  const them = await getRating(db, to);
  const w = newWords(Math.round((me.rating + them.rating) / 2));
  const id = newId();
  await db.query(
    `INSERT INTO duel (id, kind, status, curve, seed, quiz_ids, player_a, player_b, a_rating)
     VALUES ($1, 'challenge', 'proposed', $2, $3, $4, $5, $6, $7)`, [id, w.curve, w.seed, w.quizIds, user.id, to, me.rating]);
  onSent?.(to);
  return { status: 200, body: { id } };
}

/** The challenged player accepts: the duel opens for both and from now on it can't be cancelled. */
export async function acceptChallenge(db: Pool, user: User, id: string, onAccepted?: (otherId: string) => void): Promise<Res> {
  await settleStale(db, user.id);
  const { rows } = await db.query(
    `UPDATE duel SET status = 'open', created_at = now()
     WHERE id = $1 AND kind = 'challenge' AND status = 'proposed' AND player_b = $2 RETURNING player_a`, [id, user.id]);
  if (!rows[0]) return { status: 409, body: { error: 'not-playable' } };
  onAccepted?.(rows[0].player_a);
  return { status: 200, body: { ok: true } };
}

/**
 * Starts your game in a duel where it's your turn: from now on the game counts. The words go to the
 * server-run game only; the client gets the run id. Opening it again (e.g. after a reload) resumes it.
 * Random duels can be played by both sides in any order; in a friend duel the invited friend plays after the creator.
 */
export async function playDuel(db: Pool, open: RunOpener, user: User, id: string): Promise<Res> {
  await settleStale(db, user.id);
  const prev = await existingRun(db, user.id, 'duel', id);
  if (prev?.finished) return { status: 409, body: { error: 'already-played' } };
  const { rows } = prev
    ? await db.query(
      `SELECT id, kind, curve, seed, quiz_ids, player_a, player_b, a_solved, b_solved FROM duel
       WHERE id = $1 AND status = 'open' AND (player_a = $2 OR player_b = $2)`, [id, user.id])
    : await db.query(
      `UPDATE duel SET
         a_started_at = CASE WHEN player_a = $2 THEN now() ELSE a_started_at END,
         b_started_at = CASE WHEN player_b = $2 THEN now() ELSE b_started_at END
       WHERE id = $1 AND status = 'open' AND (
         (player_a = $2 AND a_started_at IS NULL)
         OR (player_b = $2 AND b_started_at IS NULL AND (kind <> 'friend' OR a_finished_at IS NOT NULL)))
       RETURNING id, kind, curve, seed, quiz_ids, player_a, player_b, a_solved, b_solved`, [id, user.id]);
  const d = rows[0];
  if (!d) return { status: 409, body: { error: 'not-playable' } };
  const runId = await openRun(db, open, user, 'duel', id,
    { quizIds: d.quiz_ids, seed: Number(d.seed), curve: d.curve as Curve }, prev?.id);
  const oppId: string = d.player_a === user.id ? d.player_b : d.player_a;
  const solved = d.player_a === user.id ? d.b_solved : d.a_solved;
  const them = await getRating(db, oppId);
  return {
    status: 200,
    body: {
      id: d.id, kind: d.kind, curve: d.curve, runId,
      opponent: { id: oppId, name: await userName(db, oppId), rating: them.rating, solved },
    },
  };
}

/**
 * Says no before anything is played: the invited friend declines a friend duel, the challenged player declines
 * a challenge, the challenger withdraws it while it's unanswered. `onClosed` is told about the other player.
 */
export async function declineDuel(db: Pool, user: User, id: string, onClosed?: (otherId: string) => void): Promise<Res> {
  const { rows } = await db.query(
    `UPDATE duel SET
       status = CASE WHEN player_a = $2 THEN 'cancelled' ELSE 'declined' END,
       cancelled_by = CASE WHEN player_a = $2 THEN $2 END, finished_at = now()
     WHERE id = $1 AND (
       (kind = 'friend' AND status = 'open' AND player_b = $2 AND b_started_at IS NULL)
       OR (kind = 'challenge' AND status = 'proposed' AND (player_a = $2 OR player_b = $2)))
     RETURNING CASE WHEN player_a = $2 THEN player_b ELSE player_a END AS other`, [id, user.id]);
  if (!rows[0]) return { status: 409, body: { error: 'not-playable' } };
  onClosed?.(rows[0].other);
  return { status: 200, body: { ok: true } };
}

/**
 * Result of one game, reported by its server-run game (runs.ts recordRun). When both players have a
 * result, the duel closes and the ratings change. Ignored if the duel meanwhile closed.
 */
export async function recordDuelRun(db: Pool, user: User, id: string,
  r: { solved: number; tiebreakMs: number; words: unknown[]; abandoned: boolean }): Promise<void> {
  await tx(db, async (c) => {
    const { rows } = await c.query('SELECT * FROM duel WHERE id = $1 FOR UPDATE', [id]);
    const d = rows[0] as DuelRow | undefined;
    if (!d) return;
    const side = d.player_a === user.id ? 'a' : d.player_b === user.id ? 'b' : null;
    if (!side || d.status !== 'open' || !d[`${side}_started_at`] || d[`${side}_finished_at`]) return;
    await finishSide(c, d, side, r);
  });
}

/**
 * Stores one side's result (inside a transaction, duel row locked) and closes the duel if the other side has one.
 * An abandonment before the other player has started cancels the duel for both, without rating change.
 */
async function finishSide(c: PoolClient, d: DuelRow, side: 'a' | 'b',
  r: { solved: number; tiebreakMs: number; words: unknown[]; abandoned: boolean }) {
  const other = side === 'a' ? 'b' : 'a';
  const cancel = r.abandoned && !d[`${other}_started_at`];
  await c.query(
    `UPDATE duel SET ${side}_solved = $2, ${side}_tiebreak_ms = $3, ${side}_words = $4, ${side}_abandoned = $5, ${side}_finished_at = now()
       ${cancel ? `, status = 'cancelled', finished_at = now()` : ''}
     WHERE id = $1`, [d.id, r.solved, r.tiebreakMs, JSON.stringify(r.words), r.abandoned]);
  if (cancel) return;
  if (d[`${other}_finished_at`]) {
    await settle(c, { ...d, [`${side}_solved`]: r.solved, [`${side}_tiebreak_ms`]: r.tiebreakMs, [`${side}_abandoned`]: r.abandoned });
  }
}

const scoreOf = (d: DuelRow, s: 'a' | 'b') => ({ solved: d[`${s}_solved`]!, tiebreakMs: d[`${s}_tiebreak_ms`]!, abandoned: d[`${s}_abandoned`] });

/**
 * Closes a duel where both players have a result and applies the rating change; if both abandoned,
 * the duel is cancelled without rating change. Runs inside a transaction.
 */
async function settle(c: PoolClient, d: DuelRow) {
  const score = duelOutcome(scoreOf(d, 'a'), scoreOf(d, 'b'));
  if (score === null) {
    await c.query(`UPDATE duel SET status = 'cancelled', finished_at = now() WHERE id = $1`, [d.id]);
    return;
  }
  const a = d.player_a;
  const b = d.player_b!;
  await c.query(
    `INSERT INTO player_rating (user_id) VALUES ($1), ($2) ON CONFLICT (user_id) DO NOTHING`, [a, b]);
  // Lock in a fixed order so two duels between the same players can't deadlock.
  const locked = await c.query(
    `SELECT user_id, rating FROM player_rating WHERE user_id = ANY($1) ORDER BY user_id COLLATE "C" FOR UPDATE`, [[a, b]]);
  const ra = locked.rows.find((r) => r.user_id === a)!.rating as number;
  const rb = locked.rows.find((r) => r.user_id === b)!.rating as number;
  const [da, db] = ratingDeltas(ra, rb, score);
  const bump = (s: number) => (s === 1 ? 'wins = wins + 1' : s === 0 ? 'losses = losses + 1' : 'draws = draws + 1');
  await c.query(`UPDATE player_rating SET rating = rating + $2, games = games + 1, ${bump(score)}, updated_at = now() WHERE user_id = $1`, [a, da]);
  await c.query(`UPDATE player_rating SET rating = rating + $2, games = games + 1, ${bump(1 - score)}, updated_at = now() WHERE user_id = $1`, [b, db]);
  await c.query(`UPDATE duel SET status = 'finished', a_delta = $2, b_delta = $3, finished_at = now() WHERE id = $1`, [d.id, da, db]);
}

/**
 * Applies the time rules to the duels of one player (lazily, when they look at them):
 * - a player received the words and never sent the game within ABANDON_MS: they abandoned it
 *   (the other wins; the duel is cancelled if they abandoned too or the other hadn't started);
 * - DUEL_EXPIRY_MS passed: a friend duel nobody accepted expires; in a random duel whoever never played
 *   loses if the other played, and it expires if neither did.
 */
export async function settleStale(db: Pool, userId: string) {
  await db.query(
    `UPDATE duel SET status = 'expired', finished_at = now()
     WHERE (player_a = $1 OR player_b = $1) AND status = 'proposed'
       AND created_at < now() - make_interval(secs => ${CHALLENGE_ANSWER_MS / 1000})`, [userId]);
  const abandon = `now() - make_interval(secs => ${ABANDON_MS / 1000})`;
  const expiry = `now() - make_interval(secs => ${DUEL_EXPIRY_MS / 1000})`;
  await db.query(
    `UPDATE duel SET status = 'expired', finished_at = now()
     WHERE (player_a = $1 OR player_b = $1) AND status = 'open' AND b_started_at IS NULL AND (
       (kind = 'friend' AND a_finished_at < ${expiry}) OR (kind <> 'friend' AND created_at < ${expiry} AND a_started_at IS NULL))`, [userId]);
  const { rows } = await db.query(
    `SELECT id FROM duel WHERE (player_a = $1 OR player_b = $1) AND status = 'open'
       AND ((a_started_at < ${abandon} AND a_finished_at IS NULL) OR (b_started_at < ${abandon} AND b_finished_at IS NULL)
         OR (kind <> 'friend' AND created_at < ${expiry} AND (a_started_at IS NULL OR b_started_at IS NULL)))
     LIMIT 20`, [userId]);
  for (const { id } of rows) {
    await tx(db, async (c) => {
      const r = await c.query(`SELECT * FROM duel WHERE id = $1 AND status = 'open' FOR UPDATE`, [id]);
      const d = r.rows[0] as DuelRow | undefined;
      if (!d) return;
      const late = (t: Date | null) => !!t && Date.now() - t.getTime() > ABANDON_MS;
      const expired = d.kind !== 'friend' && Date.now() - d.created_at.getTime() > DUEL_EXPIRY_MS;
      const side = !d.a_finished_at && (late(d.a_started_at) || (expired && !d.a_started_at && d.b_finished_at)) ? 'a'
        : !d.b_finished_at && (late(d.b_started_at) || (expired && !d.b_started_at && d.a_finished_at)) ? 'b' : null;
      if (side) await finishSide(c, d, side, { solved: 0, tiebreakMs: 0, words: [], abandoned: true });
    });
  }
}

export type DuelListItem = {
  id: string;
  kind: Kind;
  /** cancelled = abandoned by both, or by one before the other started: no result. */
  /**
   * proposed = challenge waiting for an answer; cancelled = withdrawn before the answer, abandoned by both,
   * or by one before the other started: no result.
   */
  status: 'proposed' | 'open' | 'finished' | 'declined' | 'expired' | 'cancelled';
  /** You were challenged (you are player B of a challenge): you answer it. */
  incoming: boolean;
  /** Withdrawn by its challenger before the answer. */
  cancelledBy: 'me' | 'them' | null;
  /** The opponent with their current level; null while a random duel waits for one. */
  opponent: { id: string; name: string; rating: number } | null;
  createdAt: string;
  /** When the current state began (e.g. when it became your turn). */
  since: string;
  /** When an open duel expires, if nobody plays it. */
  expiresAt: string | null;
  me: { solved: number; tiebreakMs: number; abandoned: boolean } | null;
  /** The opponent's result (score only: their words are shown once you have played). */
  them: { solved: number; tiebreakMs: number; abandoned: boolean } | null;
  outcome: 'win' | 'loss' | 'draw' | null;
  delta: number | null;
  /** While the duel is open: your level change if you win, draw or lose against the opponent's current level. */
  stakes: { win: number; draw: number; loss: number } | null;
  /** You received the words but the result hasn't arrived yet. */
  inProgress: boolean;
};

/** Duels of user $1 with names and current levels of both players, filtered by `where`. */
const listSql = (where: string) => `
  SELECT d.*, ua.name AS a_name, ub.name AS b_name,
    coalesce(ra.rating, ${DEFAULT_RATING}) AS a_level, coalesce(rb.rating, ${DEFAULT_RATING}) AS b_level FROM duel d
  JOIN "user" ua ON ua.id = d.player_a
  LEFT JOIN "user" ub ON ub.id = d.player_b
  LEFT JOIN player_rating ra ON ra.user_id = d.player_a
  LEFT JOIN player_rating rb ON rb.user_id = d.player_b
  WHERE (d.player_a = $1 OR d.player_b = $1) AND ${where}
  ORDER BY coalesce(d.finished_at, d.created_at) DESC LIMIT 100`;

type ListRow = DuelRow & { a_name: string; b_name: string | null; a_level: number; b_level: number };

function toItem(r: ListRow, me: string): DuelListItem {
  const mine = r.player_a === me ? 'a' : 'b';
  const theirs = mine === 'a' ? 'b' : 'a';
  const res = (s: 'a' | 'b') => (r[`${s}_finished_at`] ? scoreOf(r, s) : null);
  const myRes = res(mine);
  const theirRes = res(theirs);
  const oppId = mine === 'a' ? r.player_b : r.player_a;
  const oppName = mine === 'a' ? r.b_name : r.a_name;
  const oppLevel = mine === 'a' ? r.b_level : r.a_level;
  const finished = r.status === 'finished';
  const score = finished && myRes && theirRes ? duelOutcome(myRes, theirRes) : null;
  const openSince = r.kind !== 'friend' ? r.created_at : r.a_finished_at ?? r.created_at;
  const myLevel = mine === 'a' ? r.a_level : r.b_level;
  const stakes = (r.status === 'open' || r.status === 'proposed') && oppId
    ? { win: ratingDeltas(myLevel, oppLevel, 1)[0], draw: ratingDeltas(myLevel, oppLevel, 0.5)[0], loss: ratingDeltas(myLevel, oppLevel, 0)[0] }
    : null;
  const expiresAt = r.status === 'proposed' ? new Date(r.created_at.getTime() + CHALLENGE_ANSWER_MS)
    : r.status !== 'open' ? null
    : r.kind !== 'friend' ? (myRes ? null : new Date(r.created_at.getTime() + DUEL_EXPIRY_MS))
      : r.a_finished_at && !r.b_started_at ? new Date(r.a_finished_at.getTime() + DUEL_EXPIRY_MS) : null;
  return {
    id: r.id,
    kind: r.kind,
    status: r.status as DuelListItem['status'],
    opponent: oppId ? { id: oppId, name: oppName ?? '', rating: oppLevel } : null,
    createdAt: r.created_at.toISOString(),
    since: (r.finished_at ?? (r.kind === 'friend' && mine === 'a' ? r.a_finished_at ?? r.created_at : r[`${mine}_finished_at`] ?? openSince)).toISOString(),
    expiresAt: expiresAt?.toISOString() ?? null,
    me: myRes,
    them: theirRes,
    incoming: r.kind === 'challenge' && mine === 'b',
    cancelledBy: r.cancelled_by ? (r.cancelled_by === me ? 'me' : 'them') : null,
    outcome: score === null ? null : score === 1 ? 'win' : score === 0 ? 'loss' : 'draw',
    delta: finished ? r[`${mine}_delta`] : null,
    stakes,
    inProgress: !!r[`${mine}_started_at`] && !r[`${mine}_finished_at`],
  };
}

/**
 * "Partite": duels to play, waiting for the opponent, and finished (last 60 days), your level, and whether
 * you are in the queue for a random opponent (the pairing is retried here; `onPaired` as in startRandomDuel).
 */
export async function myDuels(db: Pool, user: User, onPaired?: (otherId: string) => void) {
  await settleStale(db, user.id);
  const other = await retrySeek(db, user.id);
  if (other) onPaired?.(other);
  const { rows } = await db.query(listSql(
    `(d.status IN ('proposed', 'open') OR (d.status IN ('finished', 'declined', 'expired', 'cancelled') AND d.finished_at > now() - interval '60 days'))`), [user.id]);
  const items = rows.map((r) => toItem(r, user.id));
  const challenges = items.filter((i) => i.status === 'proposed');
  const toPlay = items.filter((i) => i.status === 'open' && !i.me && !i.inProgress);
  const waiting = items.filter((i) => i.status === 'open' && (i.me || i.inProgress));
  const finished = items.filter((i) => i.status !== 'open' && i.status !== 'proposed');
  const week = await db.query(
    `SELECT coalesce(sum(CASE WHEN player_a = $1 THEN a_delta ELSE b_delta END), 0)::int AS d FROM duel
     WHERE (player_a = $1 OR player_b = $1) AND status = 'finished' AND finished_at > now() - interval '7 days'`, [user.id]);
  return {
    rating: { ...(await getRating(db, user.id)), week: week.rows[0].d as number },
    seeking: await seekOf(db, user.id), challenges, toPlay, waiting, finished,
  };
}

export interface DuelToPlay {
  id: string;
  kind: Kind;
  /** A challenge waiting for your answer (else: it's your turn to play). */
  challenge?: boolean;
  opponent: { id: string; name: string };
  since: string;
  expiresAt: string | null;
}

/**
 * Duels where it's your turn (for notifications): a random duel you were paired into and haven't played,
 * or a friend duel the creator has played.
 */
export async function duelsToPlay(db: Pool, userId: string): Promise<DuelToPlay[]> {
  const { rows } = await db.query(
    `SELECT d.id, d.kind, o.id AS opp_id, o.name AS opp_name,
       CASE WHEN d.kind <> 'friend' THEN d.created_at ELSE d.a_finished_at END AS since
     FROM duel d JOIN "user" o ON o.id = CASE WHEN d.player_a = $1 THEN d.player_b ELSE d.player_a END
     WHERE d.status = 'open' AND (
       (d.kind <> 'friend' AND d.status = 'open' AND ((d.player_a = $1 AND d.a_started_at IS NULL) OR (d.player_b = $1 AND d.b_started_at IS NULL)))
       OR (d.kind = 'friend' AND d.player_b = $1 AND d.b_started_at IS NULL AND d.a_finished_at IS NOT NULL))
     ORDER BY since DESC LIMIT 50`, [userId]);
  const incoming = await db.query(
    `SELECT d.id, o.id AS opp_id, o.name AS opp_name, d.created_at FROM duel d JOIN "user" o ON o.id = d.player_a
     WHERE d.kind = 'challenge' AND d.status = 'proposed' AND d.player_b = $1
       AND d.created_at > now() - make_interval(secs => ${CHALLENGE_ANSWER_MS / 1000})`, [userId]);
  const asked: DuelToPlay[] = incoming.rows.map((r) => ({
    id: r.id, kind: 'challenge', challenge: true, opponent: { id: r.opp_id, name: r.opp_name },
    since: r.created_at.toISOString(), expiresAt: new Date(r.created_at.getTime() + CHALLENGE_ANSWER_MS).toISOString(),
  }));
  return [...asked, ...rows
    .map((r) => ({
      id: r.id, kind: r.kind, opponent: { id: r.opp_id, name: r.opp_name },
      since: r.since.toISOString(), expiresAt: new Date(r.since.getTime() + DUEL_EXPIRY_MS).toISOString(),
    }))
    .filter((d) => Date.parse(d.expiresAt) > Date.now())];
}

/** Outcome and time per word, without the quiz id: the client gets the words from `quizzes`, by position. */
export function withoutIds(words: unknown): { outcome: string; ms: number }[] {
  return Array.isArray(words) ? words.map((w: { outcome: string; ms: number }) => ({ outcome: w.outcome, ms: w.ms })) : [];
}

/** One duel, with both games word by word once you have played (for the results screen). */
export async function getDuel(db: Pool, user: User, id: string): Promise<Res> {
  const { rows } = await db.query(listSql('d.id = $2'), [user.id, id]);
  const r = rows[0];
  if (!r) return { status: 404, body: { error: 'not-found' } };
  const item = toItem(r, user.id);
  const mine = r.player_a === user.id ? 'a' : 'b';
  const theirs = mine === 'a' ? 'b' : 'a';
  return {
    status: 200,
    body: {
      ...item,
      // Word and clue of each word, only once you have played (ids stay on the server).
      quizzes: item.me ? quizzesByIds(r.quiz_ids).map((q) => ({ word: q.word, clue: q.clue })) : undefined,
      myWords: item.me ? withoutIds(r[`${mine}_words`]) : undefined,
      theirWords: item.me && item.them ? withoutIds(r[`${theirs}_words`]) : undefined,
      rating: await getRating(db, user.id),
    },
  };
}

/** Current level of several users (DEFAULT_RATING for those who never played a rated duel). */
export async function ratingsOf(db: Pool | PoolClient, userIds: readonly string[]): Promise<Map<string, number>> {
  const out = new Map(userIds.map((id) => [id, DEFAULT_RATING] as [string, number]));
  if (!userIds.length) return out;
  const { rows } = await db.query('SELECT user_id, rating FROM player_rating WHERE user_id = ANY($1)', [[...userIds]]);
  for (const r of rows) out.set(r.user_id, r.rating);
  return out;
}
