import type { Pool } from 'pg';
import { buildDeck, CHALLENGE_WORDS, DEFAULT_MATCH_RULES, scoreEntry, type Curve } from '@lexfaceoff/game-core';
import { getQuizzes, shortId } from '@lexfaceoff/quiz-data';

const CURVES: Curve[] = ['facile', 'progressiva', 'difficile'];

export interface User { id: string; name: string }

function newId(): string {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => a[b % a.length]).join('');
}

/** Crea una sfida: fissa le prime parole del mazzo, così restano uguali per tutti. */
export async function createChallenge(db: Pool, user: User, curve: unknown) {
  const c = CURVES.includes(curve as Curve) ? (curve as Curve) : 'progressiva';
  const seed = crypto.getRandomValues(new Uint32Array(1))[0]! >>> 1;
  const deck = buildDeck(getQuizzes('it'), seed, c);
  const ids = Array.from({ length: CHALLENGE_WORDS }, (_, i) => shortId(deck(i).id));
  const id = newId();
  await db.query('INSERT INTO challenge (id, creator_id, curve, seed, quiz_ids) VALUES ($1, $2, $3, $4, $5)', [id, user.id, c, seed, ids]);
  return { id, curve: c, seed, quizIds: ids };
}

export async function getChallenge(db: Pool, id: string, user: User | null) {
  const { rows } = await db.query(
    `SELECT c.id, c.curve, c.seed, c.quiz_ids, c.created_at, c.creator_id, u.name AS creator_name
     FROM challenge c JOIN "user" u ON u.id = c.creator_id WHERE c.id = $1`, [id]);
  const c = rows[0];
  if (!c) return null;
  const entries = await db.query(
    `SELECT user_id, name, solved, tiebreak_ms, words, finished_at FROM challenge_entry
     WHERE challenge_id = $1 ORDER BY solved DESC, tiebreak_ms DESC, finished_at ASC`, [id]);
  const played = !!user && entries.rows.some((e) => e.user_id === user.id);
  return {
    id: c.id, curve: c.curve, seed: Number(c.seed), createdAt: c.created_at,
    creator: { name: c.creator_name, me: user?.id === c.creator_id },
    // Le parole si mandano solo a chi deve ancora giocare (o ha già giocato).
    quizIds: c.quiz_ids as string[],
    played,
    entries: entries.rows.map((e) => ({
      name: e.name, solved: e.solved, tiebreakMs: e.tiebreak_ms, me: e.user_id === user?.id,
      // Le parole giocate dagli altri si vedono solo dopo aver giocato.
      words: played ? e.words : undefined,
    })),
  };
}

export async function submitEntry(db: Pool, id: string, user: User, body: { words?: unknown }) {
  const { rows } = await db.query('SELECT quiz_ids FROM challenge WHERE id = $1', [id]);
  if (!rows[0]) return { status: 404, body: { error: 'not-found' } };
  const r = scoreEntry(body.words, rows[0].quiz_ids, DEFAULT_MATCH_RULES.playerTimeMs);
  if (!r.ok) return { status: 400, body: { error: r.error } };
  // The leaderboard shows the account name (no free-text names now that everyone has an account).
  const name = user.name.slice(0, 20);
  const ins = await db.query(
    `INSERT INTO challenge_entry (challenge_id, user_id, name, solved, tiebreak_ms, words)
     VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT DO NOTHING`,
    [id, user.id, name, r.solved, r.tiebreakMs, JSON.stringify(r.words)]);
  if (!ins.rowCount) return { status: 409, body: { error: 'already-played' } };
  return { status: 200, body: { solved: r.solved, tiebreakMs: r.tiebreakMs } };
}

/** Sfide create o giocate dall'utente, le più recenti prima. */
export async function myChallenges(db: Pool, user: User) {
  const { rows } = await db.query(
    `SELECT c.id, c.curve, c.created_at, u.name AS creator_name, c.creator_id = $1 AS mine,
       me.solved AS my_solved, me.tiebreak_ms AS my_tiebreak,
       (SELECT count(*) FROM challenge_entry e WHERE e.challenge_id = c.id)::int AS players,
       (SELECT json_build_object('name', e.name, 'solved', e.solved, 'tiebreakMs', e.tiebreak_ms) FROM challenge_entry e
         WHERE e.challenge_id = c.id ORDER BY e.solved DESC, e.tiebreak_ms DESC, e.finished_at ASC LIMIT 1) AS leader
     FROM challenge c JOIN "user" u ON u.id = c.creator_id
     LEFT JOIN challenge_entry me ON me.challenge_id = c.id AND me.user_id = $1
     WHERE c.creator_id = $1 OR me.user_id IS NOT NULL
       OR c.id IN (SELECT ref FROM invite WHERE to_user = $1 AND kind = 'challenge')
     ORDER BY c.created_at DESC LIMIT 50`, [user.id]);
  return rows.map((r) => ({
    id: r.id, curve: r.curve, createdAt: r.created_at, creatorName: r.creator_name, mine: r.mine,
    my: r.my_solved === null ? null : { solved: r.my_solved, tiebreakMs: r.my_tiebreak },
    players: r.players, leader: r.leader,
  }));
}
