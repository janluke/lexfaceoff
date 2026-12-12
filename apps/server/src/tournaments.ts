/**
 * Online tournaments between friends.
 *
 * The organizer picks a name, a format, the friends to invite and how long each match
 * stays open. Invited friends join or decline; the organizer starts the tournament when
 * at least 3 players (organizer included) are in. Matches are played "in differita": both
 * players get the same words and play them when they like, before the round's deadline.
 *
 * Round robin: every match is open from the start, to play in any order; the rounds
 * ("giornate") are only a suggested plan, and every match shares the tournament's deadline.
 * Knockout: rounds open one at a time, each with its own deadline.
 * Each match can also be played live: one player opens a duel room for it and invites the
 * other (waiting room, optional video); the room reports the result here. Differita stays
 * the fallback, so a tournament never waits for two friends to be online together.
 * A match is decided as soon as both players have played, or when its deadline passes
 * (whoever played wins; see decideMatch for the rest). There is no
 * scheduler: every read that touches a tournament settles it first (`settle`), so expired
 * deadlines and new rounds are applied lazily. Online tournaments never change the ELO level.
 */
import { ratingsOf } from './duels';
import type { Pool, PoolClient } from 'pg';
import {
  buildDeck, CHALLENGE_WORDS, createTournament, currentRound, decideMatch, playableMatches,
  recordResult, standings, TOURNAMENT_FORMATS, TOURNAMENT_MAX_PLAYERS, TOURNAMENT_MIN_PLAYERS,
  tournamentWinner, type Tournament, type TournamentFormat,
} from '@lexfaceoff/game-core';
import { getQuizzes } from '@lexfaceoff/quiz-data';
import { existingRun, openRun, type RunOpener } from './runs';
import type { User } from './challenges';
import { areFriends } from './friends';
import { isBlockedEitherWay } from './safety';

/** Knockout: choices for the time to play each round's match. */
export const MATCH_HOURS = [12, 24, 48, 72] as const;
export const DEFAULT_MATCH_HOURS = 24;
/** Round robin: choices for how long the whole tournament lasts. */
export const DURATION_DAYS = [3, 7, 14, 30] as const;
export const DEFAULT_DURATION_DAYS = 7;
const NAME_MAX = 40;
/** Tournaments settled per list/notification read (bounds the work of one request). */
const SETTLE_LIMIT = 20;
/** While a live room is this fresh, the match can't be played in differita (and vice versa). */
export const LIVE_HOLD_MINUTES = 30;

type Status = 'open' | 'running' | 'finished' | 'cancelled';
type Reply = { status: number; body: unknown };
const fail = (status: number, error: string): Reply => ({ status, body: { error } });

function newId(): string {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => a[b % a.length]).join('');
}

async function inTransaction<T>(db: Pool, fn: (c: PoolClient) => Promise<T>): Promise<T> {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const out = await fn(c);
    await c.query('COMMIT');
    return out;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/**
 * Players' level, used to give the knockout byes to the strongest players.
 * Players who never played a rated duel have the starting level; ties are drawn at random.
 */
const levelsOf = ratingsOf;

/** Seed order for an online tournament: highest level first, ties drawn at random. */
async function seedOrder(db: PoolClient, players: { id: string; name: string }[]) {
  const levels = await levelsOf(db, players.map((p) => p.id));
  const draw = new Map(players.map((p) => [p.id, crypto.getRandomValues(new Uint32Array(1))[0]!]));
  return [...players].sort((x, y) => (levels.get(y.id)! - levels.get(x.id)!) || draw.get(x.id)! - draw.get(y.id)!);
}

/** Fixes the words of a new match, the same for both players (as in a challenge). */
function matchWords() {
  const seed = crypto.getRandomValues(new Uint32Array(1))[0]! >>> 1;
  const deck = buildDeck(getQuizzes('it'), seed, 'progressiva');
  // Full ids: they stay on the server (they contain the word).
  return { seed, quizIds: Array.from({ length: CHALLENGE_WORDS }, (_, i) => deck(i).id) };
}

/**
 * Applies everything that is due: decides matches that both players played or whose
 * deadline passed, opens the matches of the round now in play, closes the tournament.
 * Runs inside a transaction holding the tournament row lock.
 */
async function settleLocked(c: PoolClient, id: string): Promise<void> {
  const { rows } = await c.query('SELECT status, state, match_hours, ends_at FROM tournament WHERE id = $1 FOR UPDATE', [id]);
  const row = rows[0];
  if (!row || row.status !== 'running' || !row.state) return;
  let t = row.state as Tournament;
  let changed = false;

  const open = await c.query(
    `SELECT m.match_id, m.player_a, m.player_b, m.live_winner,
       -- a game started before the deadline may finish after it: the match waits for it (a few minutes)
       m.deadline <= now() AND NOT EXISTS (SELECT 1 FROM game_run g WHERE g.kind = 'tournament'
         AND g.ref = m.tournament_id || '/' || m.match_id AND g.finished_at IS NULL
         AND g.created_at > now() - interval '6 minutes') AS expired,
       (SELECT json_object_agg(e.user_id, json_build_object('solved', e.solved, 'tiebreakMs', e.tiebreak_ms))
          FROM tournament_entry e WHERE e.tournament_id = m.tournament_id AND e.match_id = m.match_id) AS entries
     FROM tournament_match m WHERE m.tournament_id = $1 AND m.decided_at IS NULL`, [id]);
  for (const m of open.rows) {
    const entries = (m.entries ?? {}) as Record<string, { solved: number; tiebreakMs: number }>;
    const a = entries[m.player_a] ?? null;
    const b = entries[m.player_b] ?? null;
    if (!m.live_winner && !(a && b) && !m.expired) continue;
    const match = t.matches.find((x) => x.id === m.match_id);
    if (!match || match.result) continue;
    // A live duel is won on the clock: its winner stands even with fewer words solved.
    t = recordResult(t, match.id, m.live_winner ? { winner: m.live_winner, a, b } : decideMatch(t, match, a, b));
    await c.query('UPDATE tournament_match SET decided_at = now() WHERE tournament_id = $1 AND match_id = $2', [id, m.match_id]);
    changed = true;
  }

  // Round robin: everything is open until the end. Knockout: only the round in play.
  const round = currentRound(t);
  const toOpen = t.format === 'round-robin' ? playableMatches(t) : playableMatches(t).filter((x) => x.round === round);
  if (toOpen.length) {
    const existing = await c.query('SELECT match_id FROM tournament_match WHERE tournament_id = $1', [id]);
    const have = new Set(existing.rows.map((r) => r.match_id as string));
    for (const m of toOpen.filter((x) => !have.has(x.id))) {
      const w = matchWords();
      await c.query(
        `INSERT INTO tournament_match (tournament_id, match_id, round, player_a, player_b, seed, quiz_ids, deadline)
         VALUES ($1, $2, $3, $4, $5, $6, $7, coalesce($9::timestamptz, now() + make_interval(hours => $8)))`,
        [id, m.id, m.round, m.a, m.b, w.seed, w.quizIds, row.match_hours ?? 0, row.ends_at]);
    }
  }

  if (changed) {
    await c.query(
      `UPDATE tournament SET state = $2, status = CASE WHEN $3 THEN 'finished' ELSE status END,
         ended_at = CASE WHEN $3 THEN now() ELSE ended_at END WHERE id = $1`,
      [id, JSON.stringify(t), t.ended !== null]);
  }
}

export const settle = (db: Pool, id: string) => inTransaction(db, (c) => settleLocked(c, id));

/** Settles the running tournaments the user takes part in. */
async function settleMine(db: Pool, user: User) {
  const { rows } = await db.query(
    `SELECT t.id FROM tournament t JOIN tournament_player p ON p.tournament_id = t.id
     WHERE p.user_id = $1 AND p.status = 'joined' AND t.status = 'running'
       AND EXISTS (SELECT 1 FROM tournament_match m WHERE m.tournament_id = t.id AND m.decided_at IS NULL
                   AND (m.deadline <= now() OR (SELECT count(*) FROM tournament_entry e
                        WHERE e.tournament_id = m.tournament_id AND e.match_id = m.match_id) = 2))
     ORDER BY t.started_at LIMIT $2`, [user.id, SETTLE_LIMIT]);
  for (const r of rows) await settle(db, r.id);
}

// ---- Organizing ----

export async function createTournamentFor(db: Pool, user: User, body: Record<string, unknown>): Promise<Reply> {
  const name = typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ').slice(0, NAME_MAX) : '';
  const format = body.format as TournamentFormat;
  const hours = format === 'knockout' ? Number(body.matchHours ?? DEFAULT_MATCH_HOURS) : null;
  const days = format === 'round-robin' ? Number(body.durationDays ?? DEFAULT_DURATION_DAYS) : null;
  const invite = Array.isArray(body.invite) ? [...new Set(body.invite.filter((x): x is string => typeof x === 'string'))] : [];
  if (!name) return fail(400, 'name');
  if (!TOURNAMENT_FORMATS.includes(format)) return fail(400, 'format');
  if (hours !== null && !(MATCH_HOURS as readonly number[]).includes(hours)) return fail(400, 'match-hours');
  if (days !== null && !(DURATION_DAYS as readonly number[]).includes(days)) return fail(400, 'duration');
  if (invite.includes(user.id)) return fail(400, 'self');
  if (invite.length < TOURNAMENT_MIN_PLAYERS - 1 || invite.length > TOURNAMENT_MAX_PLAYERS - 1) return fail(400, 'players');
  for (const other of invite) {
    if (!(await areFriends(db, user.id, other)) || (await isBlockedEitherWay(db, user.id, other))) return fail(400, 'not-friends');
  }
  const id = newId();
  await inTransaction(db, async (c) => {
    await c.query('INSERT INTO tournament (id, organizer_id, name, format, match_hours, duration_days) VALUES ($1, $2, $3, $4, $5, $6)',
      [id, user.id, name, format, hours, days]);
    await c.query(`INSERT INTO tournament_player (tournament_id, user_id, status, responded_at) VALUES ($1, $2, 'joined', now())`, [id, user.id]);
    await c.query(`INSERT INTO tournament_player (tournament_id, user_id, status) SELECT $1, unnest($2::text[]), 'invited'`, [id, invite]);
  });
  return { status: 200, body: { id } };
}

/** An invited friend joins or declines, while the tournament has not started. */
export async function respondToInvite(db: Pool, user: User, id: string, join: boolean): Promise<Reply> {
  const r = await db.query(
    `UPDATE tournament_player p SET status = $3, responded_at = now()
     FROM tournament t WHERE t.id = p.tournament_id AND p.tournament_id = $1 AND p.user_id = $2
       AND p.status = 'invited' AND t.status = 'open'`, [id, user.id, join ? 'joined' : 'declined']);
  return r.rowCount ? { status: 200, body: { ok: true } } : fail(404, 'not-found');
}

/** The organizer starts with the friends who joined; pending invitations lapse. */
export async function startTournament(db: Pool, user: User, id: string): Promise<Reply> {
  return inTransaction(db, async (c) => {
    const { rows } = await c.query('SELECT organizer_id, format, status FROM tournament WHERE id = $1 FOR UPDATE', [id]);
    const row = rows[0];
    if (!row) return fail(404, 'not-found');
    if (row.organizer_id !== user.id) return fail(403, 'not-organizer');
    if (row.status !== 'open') return fail(409, 'not-open');
    const joined = await c.query(
      `SELECT u.id, u.name FROM tournament_player p JOIN "user" u ON u.id = p.user_id
       WHERE p.tournament_id = $1 AND p.status = 'joined'`, [id]);
    if (joined.rows.length < TOURNAMENT_MIN_PLAYERS) return fail(409, 'too-few');
    const t = createTournament(row.format, await seedOrder(c, joined.rows));
    await c.query(
      `UPDATE tournament SET status = 'running', state = $2, started_at = now(),
         ends_at = CASE WHEN duration_days IS NULL THEN NULL ELSE now() + make_interval(days => duration_days) END WHERE id = $1`,
      [id, JSON.stringify(t)]);
    await settleLocked(c, id);
    return { status: 200, body: { ok: true } };
  });
}

/** The organizer can call off a tournament that has not started yet. */
export async function cancelTournament(db: Pool, user: User, id: string): Promise<Reply> {
  const r = await db.query(`UPDATE tournament SET status = 'cancelled', ended_at = now() WHERE id = $1 AND organizer_id = $2 AND status = 'open'`, [id, user.id]);
  return r.rowCount ? { status: 200, body: { ok: true } } : fail(404, 'not-found');
}

/**
 * The organizer edits a tournament: the name at any time (unless cancelled), the format
 * (with its timing) only before the start.
 */
export async function editTournament(db: Pool, user: User, id: string, body: Record<string, unknown>): Promise<Reply> {
  return inTransaction(db, async (c) => {
    const { rows } = await c.query('SELECT organizer_id, name, format, status FROM tournament WHERE id = $1 FOR UPDATE', [id]);
    const row = rows[0];
    if (!row) return fail(404, 'not-found');
    if (row.organizer_id !== user.id) return fail(403, 'not-organizer');
    if (row.status === 'cancelled') return fail(409, 'cancelled');

    const name = body.name === undefined ? row.name as string
      : typeof body.name === 'string' ? body.name.trim().replace(/\s+/g, ' ').slice(0, NAME_MAX) : '';
    if (!name) return fail(400, 'name');
    const format = (body.format ?? row.format) as TournamentFormat;
    const changeFormat = format !== row.format;
    // Everything is checked before writing: a refused request changes nothing.
    const hours = format === 'knockout' ? Number(body.matchHours ?? DEFAULT_MATCH_HOURS) : null;
    const days = format === 'round-robin' ? Number(body.durationDays ?? DEFAULT_DURATION_DAYS) : null;
    if (changeFormat) {
      if (!TOURNAMENT_FORMATS.includes(format)) return fail(400, 'format');
      if (hours !== null && !(MATCH_HOURS as readonly number[]).includes(hours)) return fail(400, 'match-hours');
      if (days !== null && !(DURATION_DAYS as readonly number[]).includes(days)) return fail(400, 'duration');
      if (row.status !== 'open') return fail(409, 'format-locked');
    }

    if (name !== row.name) await c.query('UPDATE tournament SET name = $2 WHERE id = $1', [id, name]);
    if (!changeFormat) return { status: 200, body: { ok: true } };
    await c.query('UPDATE tournament SET format = $2, match_hours = $3, duration_days = $4 WHERE id = $1', [id, format, hours, days]);
    return { status: 200, body: { ok: true } };
  });
}

// ---- Reading ----

async function membership(db: Pool, id: string, user: User): Promise<string | null> {
  const { rows } = await db.query('SELECT status FROM tournament_player WHERE tournament_id = $1 AND user_id = $2', [id, user.id]);
  return rows[0]?.status ?? null;
}

export async function getTournament(db: Pool, user: User, id: string): Promise<Reply> {
  const mine = await membership(db, id, user);
  if (!mine) return fail(404, 'not-found');
  await settle(db, id);
  const { rows } = await db.query(
    `SELECT t.*, u.name AS organizer_name FROM tournament t JOIN "user" u ON u.id = t.organizer_id WHERE t.id = $1`, [id]);
  const t = rows[0];
  const players = await db.query(
    `SELECT p.user_id AS id, u.name, p.status FROM tournament_player p JOIN "user" u ON u.id = p.user_id
     WHERE p.tournament_id = $1 ORDER BY p.status = 'joined' DESC, p.invited_at, u.name`, [id]);
  const matches = await db.query(
    `SELECT m.match_id, m.round, m.player_a, m.player_b, m.deadline, m.decided_at, m.live_winner IS NOT NULL AS live,
       m.live_room, m.live_at > now() - make_interval(mins => ${LIVE_HOLD_MINUTES}) AS live_open,
       array(SELECT e.user_id FROM tournament_entry e WHERE e.tournament_id = m.tournament_id AND e.match_id = m.match_id) AS played
     FROM tournament_match m WHERE m.tournament_id = $1 ORDER BY m.round, m.match_id`, [id]);
  const state = t.state as Tournament | null;
  return {
    status: 200,
    body: {
      id: t.id, name: t.name, format: t.format, matchHours: t.match_hours, durationDays: t.duration_days, endsAt: t.ends_at,
      status: t.status as Status,
      formatEditable: t.organizer_id === user.id && t.status === 'open',
      organizer: { id: t.organizer_id, name: t.organizer_name, me: t.organizer_id === user.id },
      myStatus: mine,
      createdAt: t.created_at, startedAt: t.started_at, endedAt: t.ended_at,
      players: players.rows.map((p) => ({ id: p.id, name: p.name, status: p.status, me: p.id === user.id })),
      // Results appear in the state only once a match is decided, so an opponent's
      // score is never visible before you have played.
      tournament: state,
      standings: state ? standings(state) : null,
      winner: state ? tournamentWinner(state) : null,
      matches: matches.rows.map((m) => ({
        id: m.match_id, round: m.round, a: m.player_a, b: m.player_b, deadline: m.deadline, decided: !!m.decided_at,
        live: !!m.live, liveOpen: !m.decided_at && !!m.live_open,
        played: { a: (m.played as string[]).includes(m.player_a), b: (m.played as string[]).includes(m.player_b) },
      })),
    },
  };
}

export async function myTournaments(db: Pool, user: User) {
  await settleMine(db, user);
  const { rows } = await db.query(
    `SELECT t.id, t.name, t.format, t.status, t.state, t.match_hours, t.duration_days, t.ends_at, t.created_at, t.started_at, t.ended_at,
       t.organizer_id = $1 AS organizer, u.name AS organizer_name, p.status AS my_status,
       (SELECT count(*) FROM tournament_player q WHERE q.tournament_id = t.id AND q.status = 'joined')::int AS joined,
       (SELECT count(*) FROM tournament_player q WHERE q.tournament_id = t.id AND q.status = 'invited')::int AS pending,
       (SELECT min(m.deadline) FROM tournament_match m WHERE m.tournament_id = t.id AND m.decided_at IS NULL
          AND $1 IN (m.player_a, m.player_b)
          AND NOT EXISTS (SELECT 1 FROM tournament_entry e WHERE e.tournament_id = m.tournament_id AND e.match_id = m.match_id AND e.user_id = $1)
       ) AS my_deadline,
       (SELECT count(*) FROM tournament_match m WHERE m.tournament_id = t.id AND m.decided_at IS NULL
          AND $1 IN (m.player_a, m.player_b)
          AND NOT EXISTS (SELECT 1 FROM tournament_entry e WHERE e.tournament_id = m.tournament_id AND e.match_id = m.match_id AND e.user_id = $1)
       )::int AS to_play
     FROM tournament t
     JOIN tournament_player p ON p.tournament_id = t.id AND p.user_id = $1
     JOIN "user" u ON u.id = t.organizer_id
     WHERE p.status = 'joined' OR (p.status = 'invited' AND t.status = 'open')
     ORDER BY coalesce(t.ended_at, t.started_at, t.created_at) DESC LIMIT 100`, [user.id]);
  const summary = (r: (typeof rows)[number]) => {
    const state = r.state as Tournament | null;
    const table = state ? standings(state) : null;
    const winner = state ? tournamentWinner(state) : null;
    return {
      id: r.id, name: r.name, format: r.format as TournamentFormat, status: r.status as Status, matchHours: r.match_hours,
      durationDays: r.duration_days, endsAt: r.ends_at,
      organizer: { name: r.organizer_name, me: r.organizer }, players: r.joined, pending: r.pending,
      createdAt: r.created_at, startedAt: r.started_at, endedAt: r.ended_at, early: state?.ended === 'early',
      toPlay: r.to_play, myDeadline: r.my_deadline,
      myRank: table?.find((s) => s.id === user.id)?.rank ?? null,
      winnerName: winner ? state!.entrants.find((e) => e.id === winner)!.name : null,
    };
  };
  return {
    invites: rows.filter((r) => r.my_status === 'invited').map(summary),
    // Not started yet, or in progress: "Tornei in corso".
    current: rows.filter((r) => r.my_status === 'joined' && (r.status === 'open' || r.status === 'running')).map(summary),
    past: rows.filter((r) => r.my_status === 'joined' && r.status === 'finished').map(summary),
  };
}

// ---- Playing ----

async function openMatchFor(db: Pool, user: User, id: string, matchId: string) {
  const { rows } = await db.query(
    `SELECT m.*, t.status FROM tournament_match m JOIN tournament t ON t.id = m.tournament_id
     WHERE m.tournament_id = $1 AND m.match_id = $2`, [id, matchId]);
  const m = rows[0];
  if (!m || (m.player_a !== user.id && m.player_b !== user.id)) return { error: fail(404, 'not-found') };
  if (m.status !== 'running' || m.decided_at || new Date(m.deadline).getTime() <= Date.now()) return { error: fail(409, 'closed') };
  const played = await db.query('SELECT 1 FROM tournament_entry WHERE tournament_id = $1 AND match_id = $2 AND user_id = $3', [id, matchId, user.id]);
  if (played.rowCount) return { error: fail(409, 'already-played') };
  if (m.live_at && Date.now() - new Date(m.live_at).getTime() < LIVE_HOLD_MINUTES * 60_000) return { error: fail(409, 'live-in-progress') };
  return { m };
}

/**
 * Opens (or rejoins) the live room of a match. Only before anyone has played it in
 * differita. `createRoom` makes the duel room for the two players and returns its code.
 * Returns the code and, when a new room was made, the opponent to invite.
 */
export async function startLiveMatch(db: Pool, user: User, id: string, matchId: string,
  createRoom: (players: [string, string]) => Promise<string>): Promise<Reply & { invite?: string }> {
  await settle(db, id);
  const { rows } = await db.query(
    `SELECT m.*, t.status,
       (SELECT count(*) FROM tournament_entry e WHERE e.tournament_id = m.tournament_id AND e.match_id = m.match_id)::int
       + (SELECT count(*) FROM game_run g WHERE g.kind = 'tournament' AND g.ref = m.tournament_id || '/' || m.match_id)::int AS entries
     FROM tournament_match m JOIN tournament t ON t.id = m.tournament_id WHERE m.tournament_id = $1 AND m.match_id = $2`, [id, matchId]);
  const m = rows[0];
  if (!m || (m.player_a !== user.id && m.player_b !== user.id)) return fail(404, 'not-found');
  if (m.status !== 'running' || m.decided_at || new Date(m.deadline).getTime() <= Date.now()) return fail(409, 'closed');
  if (m.entries > 0) return fail(409, 'already-played');
  const other = m.player_a === user.id ? m.player_b : m.player_a;
  const opp = (await db.query('SELECT id, name FROM "user" WHERE id = $1', [other])).rows[0] as { id: string; name: string };
  const fresh = m.live_at && Date.now() - new Date(m.live_at).getTime() < LIVE_HOLD_MINUTES * 60_000;
  if (fresh && m.live_room) return { status: 200, body: { code: m.live_room, opponent: opp, created: false } };
  const code = await createRoom([m.player_a, m.player_b]);
  await db.query('UPDATE tournament_match SET live_room = $3, live_by = $4, live_at = now() WHERE tournament_id = $1 AND match_id = $2',
    [id, matchId, code, user.id]);
  return { status: 200, body: { code, opponent: opp, created: true }, invite: other };
}

/**
 * Result of a live tournament duel, reported by its room. Ignored if the match was meanwhile
 * decided or played in differita. Returns true once recorded (or nothing is left to record).
 */
export async function recordLiveResult(db: Pool, r: {
  tournamentId: string; matchId: string; code: string;
  /** Null for a draw: the scores are stored and the tournament decides the match from them. */
  winner: string | null;
  players: { uid: string; solved: number; tiebreakMs: number; words: unknown[] }[];
}): Promise<boolean> {
  return inTransaction(db, async (c) => {
    await c.query('SELECT 1 FROM tournament WHERE id = $1 FOR UPDATE', [r.tournamentId]);
    const { rows } = await c.query(
      `SELECT player_a, player_b, live_room, decided_at,
         (SELECT count(*) FROM tournament_entry e WHERE e.tournament_id = m.tournament_id AND e.match_id = m.match_id)::int AS entries
       FROM tournament_match m WHERE tournament_id = $1 AND match_id = $2`, [r.tournamentId, r.matchId]);
    const m = rows[0];
    if (!m || m.decided_at || m.entries > 0 || m.live_room !== r.code) return true;
    if (r.winner !== null && ![m.player_a, m.player_b].includes(r.winner)) return true;
    for (const p of r.players) {
      if (p.uid !== m.player_a && p.uid !== m.player_b) continue;
      await c.query(
        `INSERT INTO tournament_entry (tournament_id, match_id, user_id, solved, tiebreak_ms, words) VALUES ($1, $2, $3, $4, $5, $6)`,
        [r.tournamentId, r.matchId, p.uid, p.solved, p.tiebreakMs, JSON.stringify(p.words)]);
    }
    if (r.winner !== null) {
      await c.query('UPDATE tournament_match SET live_winner = $3 WHERE tournament_id = $1 AND match_id = $2', [r.tournamentId, r.matchId, r.winner]);
    }
    await settleLocked(c, r.tournamentId);
    return true;
  });
}

/**
 * Plays a match in differita (only its players, only once, only before the deadline): the words go to
 * the server-run game (runs.ts), the client gets the run id. Opening it again resumes the same game.
 */
export async function playTournamentMatch(db: Pool, open: RunOpener, user: User, id: string, matchId: string): Promise<Reply> {
  await settle(db, id);
  const ref = `${id}/${matchId}`;
  const prev = await existingRun(db, user.id, 'tournament', ref);
  if (prev?.finished) return fail(409, 'already-played');
  let m;
  if (prev) {
    m = (await db.query('SELECT * FROM tournament_match WHERE tournament_id = $1 AND match_id = $2', [id, matchId])).rows[0];
    if (!m) return fail(404, 'not-found');
  } else {
    const r = await openMatchFor(db, user, id, matchId);
    if (r.error) return r.error;
    m = r.m;
  }
  const runId = await openRun(db, open, user, 'tournament', ref, { quizIds: m.quiz_ids, seed: Number(m.seed), curve: 'progressiva' }, prev?.id);
  const other = m.player_a === user.id ? m.player_b : m.player_a;
  const opp = await db.query('SELECT id, name FROM "user" WHERE id = $1', [other]);
  return { status: 200, body: { tournamentId: id, matchId, runId, deadline: m.deadline, opponent: opp.rows[0] ?? null } };
}

/**
 * Result of a match played in differita, reported by its server-run game. Ignored if the match was
 * meanwhile decided (deadline passed, played live).
 */
export async function recordTournamentRun(db: Pool, user: User, id: string, matchId: string,
  r: { solved: number; tiebreakMs: number; words: unknown[] }): Promise<void> {
  const { rows } = await db.query('SELECT player_a, player_b, decided_at FROM tournament_match WHERE tournament_id = $1 AND match_id = $2', [id, matchId]);
  const m = rows[0];
  if (!m || m.decided_at || (m.player_a !== user.id && m.player_b !== user.id)) return;
  await db.query(
    `INSERT INTO tournament_entry (tournament_id, match_id, user_id, solved, tiebreak_ms, words)
     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
    [id, matchId, user.id, r.solved, r.tiebreakMs, JSON.stringify(r.words)]);
  await settle(db, id);
}

// ---- Notifications (bell) ----

export type TournamentNotification =
  | { kind: 'tournament-invite'; tournamentId: string; tournamentName: string; from: { id: string; name: string }; at: string }
  | {
    kind: 'tournament-turn'; tournamentId: string; tournamentName: string; matchId: string;
    opponent: { id: string; name: string }; at: string; deadline: string;
  };

/** Invitations to tournaments not started yet, and matches the user still has to play. */
export async function tournamentNotifications(db: Pool, user: User): Promise<TournamentNotification[]> {
  await settleMine(db, user);
  const invites = await db.query(
    `SELECT t.id, t.name, t.organizer_id, u.name AS organizer_name, p.invited_at
     FROM tournament_player p JOIN tournament t ON t.id = p.tournament_id JOIN "user" u ON u.id = t.organizer_id
     WHERE p.user_id = $1 AND p.status = 'invited' AND t.status = 'open' ORDER BY p.invited_at DESC`, [user.id]);
  const turns = await db.query(
    `SELECT t.id, t.name, m.match_id, m.opens_at, m.deadline, o.id AS opp_id, o.name AS opp_name
     FROM tournament_match m JOIN tournament t ON t.id = m.tournament_id
     JOIN "user" o ON o.id = CASE WHEN m.player_a = $1 THEN m.player_b ELSE m.player_a END
     WHERE $1 IN (m.player_a, m.player_b) AND m.decided_at IS NULL AND m.deadline > now() AND t.status = 'running'
       AND NOT EXISTS (SELECT 1 FROM tournament_entry e WHERE e.tournament_id = m.tournament_id AND e.match_id = m.match_id AND e.user_id = $1)
     ORDER BY m.deadline`, [user.id]);
  const iso = (d: Date | string) => new Date(d).toISOString();
  return [
    ...invites.rows.map((r): TournamentNotification => ({
      kind: 'tournament-invite', tournamentId: r.id, tournamentName: r.name, from: { id: r.organizer_id, name: r.organizer_name }, at: iso(r.invited_at),
    })),
    ...turns.rows.map((r): TournamentNotification => ({
      kind: 'tournament-turn', tournamentId: r.id, tournamentName: r.name, matchId: r.match_id,
      opponent: { id: r.opp_id, name: r.opp_name }, at: iso(r.opens_at), deadline: iso(r.deadline),
    })),
  ];
}
