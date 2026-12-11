/**
 * Asynchronous 1-on-1 duels ("in differita") and the player level (Elo).
 *
 * Both players get the same words and play whenever they want; the server checks each game
 * with scoreEntry and, once both have played, updates the ratings. A random duel is created by
 * the first player and offered to the next player of a similar level; a friend duel names the
 * opponent from the start.
 */
import type { Pool, PoolClient } from 'pg';
import {
  asyncRatingWindow, buildDeck, CHALLENGE_WORDS, curveForRating, DEFAULT_MATCH_RULES, DEFAULT_RATING,
  duelOutcome, ratingDeltas, scoreEntry,
} from '@lexfaceoff/game-core';
import { getQuizzes, shortId } from '@lexfaceoff/quiz-data';
import type { User } from './challenges';

/** A game whose words were sent but whose result never arrived is abandoned after this time. */
export const ABANDON_MS = DEFAULT_MATCH_RULES.playerTimeMs + 15 * 60_000;
/**
 * Time to play an open duel. Friend duel: the friend has this long after the creator played, else it expires.
 * Random duel (from pairing): whoever hasn't played by then loses if the other has played; if neither has, it expires.
 */
export const DUEL_EXPIRY_MS = 7 * 24 * 3_600_000;

type Kind = 'random' | 'friend';
type Res = { status: number; body: unknown };

interface DuelRow {
  id: string; kind: Kind; status: string; curve: string; quiz_ids: string[];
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
  return { curve, seed, quizIds: Array.from({ length: CHALLENGE_WORDS }, (_, i) => shortId(deck(i).id)) };
}

async function userName(db: Pool | PoolClient, id: string): Promise<string> {
  const { rows } = await db.query('SELECT name FROM "user" WHERE id = $1', [id]);
  return rows[0]?.name ?? '';
}

/**
 * "Avversario casuale, in differita": joins the queue of players looking for an opponent and is paired
 * right away if someone suitable is waiting (closest level first, the accepted gap widens with waiting
 * time). Nobody plays before knowing who they face: the paired duel lands in "Da giocare" for both.
 * `onPaired` is told about the other player, who may be waiting with the app open.
 */
export async function startRandomDuel(db: Pool, user: User, onPaired?: (otherId: string) => void): Promise<Res> {
  await settleStale(db, user.id);
  const me = await getRating(db, user.id);
  await db.query(
    `INSERT INTO duel_seek (user_id, rating) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET rating = EXCLUDED.rating`,
    [user.id, me.rating]);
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

async function seekOf(db: Pool | PoolClient, userId: string): Promise<{ since: string } | null> {
  const { rows } = await db.query('SELECT created_at FROM duel_seek WHERE user_id = $1', [userId]);
  return rows[0] ? { since: (rows[0].created_at as Date).toISOString() } : null;
}

/**
 * Pairs the waiting player `userId` with another one in the queue, if any is acceptable: the gap must fit the
 * window of whichever of the two has waited longer. Creates the duel (nobody has played yet) and empties both
 * seats. Pairings are serialized with an advisory lock so two players can't both end up waiting.
 */
async function pairSeek(db: Pool, userId: string): Promise<{ id: string; other: string } | null> {
  return tx(db, async (c) => {
    await c.query(`SELECT pg_advisory_xact_lock(hashtext('duel_seek'))`);
    const mine = await c.query('SELECT rating, created_at FROM duel_seek WHERE user_id = $1', [userId]);
    const me = mine.rows[0];
    if (!me) return null;
    const { rows } = await c.query(
      `SELECT s.user_id, s.rating, s.created_at FROM duel_seek s
       WHERE s.user_id <> $1
         AND NOT EXISTS (SELECT 1 FROM block WHERE (blocker = $1 AND blocked = s.user_id) OR (blocker = s.user_id AND blocked = $1))
       ORDER BY abs(s.rating - $2), s.created_at LIMIT 50`, [userId, me.rating]);
    const now = Date.now();
    const waited = (t: Date) => now - t.getTime();
    const pick = rows.find((r) => Math.abs(r.rating - me.rating)
      <= asyncRatingWindow(Math.max(waited(r.created_at), waited(me.created_at))));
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
  return (await pairSeek(db, userId))?.other ?? null;
}

/** "Duello con amico, in differita": the creator plays now, the friend whenever they want. */
export async function startFriendDuel(db: Pool, user: User, friendId: unknown): Promise<Res> {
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
  return {
    status: 200,
    body: { id, kind: 'friend', curve: w.curve, quizIds: w.quizIds, opponent: { id: friendId, name: await userName(db, friendId), rating: them.rating } },
  };
}

/**
 * Starts your game in a duel where it's your turn: the words are sent once, and from now on the game counts.
 * Random duels can be played by both sides in any order; in a friend duel the invited friend plays after the creator.
 */
export async function playDuel(db: Pool, user: User, id: string): Promise<Res> {
  await settleStale(db, user.id);
  const { rows } = await db.query(
    `UPDATE duel SET
       a_started_at = CASE WHEN player_a = $2 THEN now() ELSE a_started_at END,
       b_started_at = CASE WHEN player_b = $2 THEN now() ELSE b_started_at END
     WHERE id = $1 AND status = 'open' AND (
       (player_a = $2 AND a_started_at IS NULL)
       OR (player_b = $2 AND b_started_at IS NULL AND (kind = 'random' OR a_finished_at IS NOT NULL)))
     RETURNING id, kind, curve, quiz_ids, player_a, player_b`, [id, user.id]);
  const d = rows[0];
  if (!d) return { status: 409, body: { error: 'not-playable' } };
  const oppId: string = d.player_a === user.id ? d.player_b : d.player_a;
  const them = await getRating(db, oppId);
  return {
    status: 200,
    body: {
      id: d.id, kind: d.kind, curve: d.curve, quizIds: d.quiz_ids,
      // The opponent's score stays hidden until you have played (see toItem).
      opponent: { id: oppId, name: await userName(db, oppId), rating: them.rating },
    },
  };
}

/**
 * Gives up a duel before playing it, without consequences: the invited friend declines a friend duel, and
 * either player cancels a random duel they haven't started (even if the other has played). Once your game
 * has started you can't withdraw: leaving counts as abandoning. `onCancelled` is told about the opponent.
 */
export async function declineDuel(db: Pool, user: User, id: string, onCancelled?: (otherId: string) => void): Promise<Res> {
  const friend = await db.query(
    `UPDATE duel SET status = 'declined', finished_at = now()
     WHERE id = $1 AND player_b = $2 AND kind = 'friend' AND status = 'open' AND b_started_at IS NULL`, [id, user.id]);
  if (friend.rowCount) return { status: 200, body: { ok: true } };
  const random = await db.query(
    `UPDATE duel SET status = 'cancelled', cancelled_by = $2, finished_at = now()
     WHERE id = $1 AND kind = 'random' AND status = 'open'
       AND ((player_a = $2 AND a_started_at IS NULL) OR (player_b = $2 AND b_started_at IS NULL))
     RETURNING CASE WHEN player_a = $2 THEN player_b ELSE player_a END AS other`, [id, user.id]);
  if (!random.rowCount) return { status: 409, body: { error: 'not-playable' } };
  onCancelled?.(random.rows[0].other);
  return { status: 200, body: { ok: true } };
}

/**
 * Result of one game, or its abandonment (`abandoned: true`, words optional). When both players have a result,
 * the duel closes and the ratings change.
 */
export async function submitDuelEntry(db: Pool, user: User, id: string, body: { words?: unknown; abandoned?: unknown }): Promise<Res> {
  return tx(db, async (c) => {
    const { rows } = await c.query('SELECT * FROM duel WHERE id = $1 FOR UPDATE', [id]);
    const d = rows[0] as DuelRow | undefined;
    if (!d) return { status: 404, body: { error: 'not-found' } };
    const side = d.player_a === user.id ? 'a' : d.player_b === user.id ? 'b' : null;
    if (!side) return { status: 404, body: { error: 'not-found' } };
    if (d.status !== 'open' || !d[`${side}_started_at`]) return { status: 409, body: { error: 'not-playable' } };
    if (d[`${side}_finished_at`]) return { status: 409, body: { error: 'already-played' } };
    const abandoned = body.abandoned === true;
    const noWords = body.words === undefined || (Array.isArray(body.words) && body.words.length === 0);
    const r = abandoned && noWords
      ? { ok: true as const, solved: 0, tiebreakMs: 0, words: [] }
      : scoreEntry(body.words, d.quiz_ids, DEFAULT_MATCH_RULES.playerTimeMs);
    if (!r.ok) return { status: 400, body: { error: r.error } };
    await finishSide(c, d, side, { solved: r.solved, tiebreakMs: r.tiebreakMs, words: r.words, abandoned });
    return { status: 200, body: { solved: r.solved, tiebreakMs: r.tiebreakMs, abandoned } };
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
  const abandon = `now() - make_interval(secs => ${ABANDON_MS / 1000})`;
  const expiry = `now() - make_interval(secs => ${DUEL_EXPIRY_MS / 1000})`;
  await db.query(
    `UPDATE duel SET status = 'expired', finished_at = now()
     WHERE (player_a = $1 OR player_b = $1) AND status = 'open' AND b_started_at IS NULL AND (
       (kind = 'friend' AND a_finished_at < ${expiry}) OR (kind = 'random' AND created_at < ${expiry} AND a_started_at IS NULL))`, [userId]);
  const { rows } = await db.query(
    `SELECT id FROM duel WHERE (player_a = $1 OR player_b = $1) AND status = 'open'
       AND ((a_started_at < ${abandon} AND a_finished_at IS NULL) OR (b_started_at < ${abandon} AND b_finished_at IS NULL)
         OR (kind = 'random' AND created_at < ${expiry} AND (a_started_at IS NULL OR b_started_at IS NULL)))
     LIMIT 20`, [userId]);
  for (const { id } of rows) {
    await tx(db, async (c) => {
      const r = await c.query(`SELECT * FROM duel WHERE id = $1 AND status = 'open' FOR UPDATE`, [id]);
      const d = r.rows[0] as DuelRow | undefined;
      if (!d) return;
      const late = (t: Date | null) => !!t && Date.now() - t.getTime() > ABANDON_MS;
      const expired = d.kind === 'random' && Date.now() - d.created_at.getTime() > DUEL_EXPIRY_MS;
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
  status: 'open' | 'finished' | 'declined' | 'expired' | 'cancelled';
  /** The opponent with their current level; null while a random duel waits for one. */
  opponent: { id: string; name: string; rating: number } | null;
  createdAt: string;
  /** When the current state began (e.g. when it became your turn). */
  since: string;
  /** When an open duel expires, if nobody plays it. */
  expiresAt: string | null;
  me: { solved: number; tiebreakMs: number; abandoned: boolean } | null;
  /** The opponent's result, only once you have played or the duel is over (so nobody cancels after seeing it). */
  them: { solved: number; tiebreakMs: number; abandoned: boolean } | null;
  /** A random duel cancelled before playing: by you or by the opponent. */
  cancelledBy: 'me' | 'them' | null;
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
  const theirRes = myRes || r.status !== 'open' ? res(theirs) : null;
  const oppId = mine === 'a' ? r.player_b : r.player_a;
  const oppName = mine === 'a' ? r.b_name : r.a_name;
  const oppLevel = mine === 'a' ? r.b_level : r.a_level;
  const finished = r.status === 'finished';
  const score = finished && myRes && theirRes ? duelOutcome(myRes, theirRes) : null;
  const openSince = r.kind === 'random' ? r.created_at : r.a_finished_at ?? r.created_at;
  const myLevel = mine === 'a' ? r.a_level : r.b_level;
  const stakes = r.status === 'open' && oppId
    ? { win: ratingDeltas(myLevel, oppLevel, 1)[0], draw: ratingDeltas(myLevel, oppLevel, 0.5)[0], loss: ratingDeltas(myLevel, oppLevel, 0)[0] }
    : null;
  const expiresAt = r.status !== 'open' ? null
    : r.kind === 'random' ? (myRes ? null : new Date(r.created_at.getTime() + DUEL_EXPIRY_MS))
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
    `(d.status = 'open' OR (d.status IN ('finished', 'declined', 'expired', 'cancelled') AND d.finished_at > now() - interval '60 days'))`), [user.id]);
  const items = rows.map((r) => toItem(r, user.id));
  const toPlay = items.filter((i) => i.status === 'open' && !i.me && !i.inProgress);
  const waiting = items.filter((i) => i.status === 'open' && (i.me || i.inProgress));
  const finished = items.filter((i) => i.status !== 'open');
  const week = await db.query(
    `SELECT coalesce(sum(CASE WHEN player_a = $1 THEN a_delta ELSE b_delta END), 0)::int AS d FROM duel
     WHERE (player_a = $1 OR player_b = $1) AND status = 'finished' AND finished_at > now() - interval '7 days'`, [user.id]);
  return {
    rating: { ...(await getRating(db, user.id)), week: week.rows[0].d as number },
    seeking: await seekOf(db, user.id), toPlay, waiting, finished,
  };
}

export interface DuelToPlay {
  id: string;
  kind: Kind;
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
       CASE WHEN d.kind = 'random' THEN d.created_at ELSE d.a_finished_at END AS since
     FROM duel d JOIN "user" o ON o.id = CASE WHEN d.player_a = $1 THEN d.player_b ELSE d.player_a END
     WHERE d.status = 'open' AND (
       (d.kind = 'random' AND ((d.player_a = $1 AND d.a_started_at IS NULL) OR (d.player_b = $1 AND d.b_started_at IS NULL)))
       OR (d.kind = 'friend' AND d.player_b = $1 AND d.b_started_at IS NULL AND d.a_finished_at IS NOT NULL))
     ORDER BY since DESC LIMIT 50`, [userId]);
  return rows
    .map((r) => ({
      id: r.id, kind: r.kind, opponent: { id: r.opp_id, name: r.opp_name },
      since: r.since.toISOString(), expiresAt: new Date(r.since.getTime() + DUEL_EXPIRY_MS).toISOString(),
    }))
    .filter((d) => Date.parse(d.expiresAt) > Date.now());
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
      quizIds: item.me ? r.quiz_ids : undefined,
      myWords: item.me ? r[`${mine}_words`] : undefined,
      theirWords: item.me && item.them ? r[`${theirs}_words`] : undefined,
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
