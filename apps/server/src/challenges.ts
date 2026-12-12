import type { Pool } from 'pg';
import { buildDeck, CHALLENGE_WORDS, DEFAULT_MATCH_RULES, scoreEntry, type Curve } from '@lexfaceoff/game-core';
import { getQuizzes, quizzesByIds } from '@lexfaceoff/quiz-data';
import { existingRun, openRun, type RunOpener } from './runs';
import { withoutIds } from './duels';

const CURVES: Curve[] = ['facile', 'progressiva', 'difficile'];

export interface User { id: string; name: string }

function newId(): string {
  const a = 'abcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => a[b % a.length]).join('');
}

/**
 * Crea una sfida: fissa le prime parole del mazzo, così restano uguali per tutti. Le parole restano sul
 * server (id completi): il link porta solo l'id della sfida, e ognuno la gioca sul server (runs.ts).
 * Con `words` la sfida nasce da una partita da solo appena giocata ("Sfida un amico" dai risultati):
 * le sue parole aprono il mazzo e il risultato di chi l'ha giocata entra in classifica.
 */
export async function createChallenge(db: Pool, user: User, body: { curve?: unknown; words?: unknown }) {
  const c = CURVES.includes(body.curve as Curve) ? (body.curve as Curve) : 'progressiva';
  const seed = crypto.getRandomValues(new Uint32Array(1))[0]! >>> 1;
  let first: string[] = [];
  let entry: ReturnType<typeof scoreEntry> | null = null;
  if (body.words !== undefined) {
    const ids = Array.isArray(body.words) ? body.words.map((w: { q?: unknown }) => String(w?.q ?? '')) : [];
    entry = scoreEntry(body.words, ids, DEFAULT_MATCH_RULES.playerTimeMs);
    if (!entry.ok || quizzesByIds(ids).length !== ids.length || !ids.every((id) => id.includes('-'))) {
      return { status: 400, body: { error: 'words' } };
    }
    first = ids.slice(0, CHALLENGE_WORDS);
  }
  const deck = buildDeck(getQuizzes('it'), seed, c, new Set(first));
  const ids = [...first, ...Array.from({ length: CHALLENGE_WORDS - first.length }, (_, i) => deck(first.length + i).id)];
  const id = newId();
  await db.query('INSERT INTO challenge (id, creator_id, curve, seed, quiz_ids) VALUES ($1, $2, $3, $4, $5)', [id, user.id, c, seed, ids]);
  if (entry?.ok) {
    await db.query(
      `INSERT INTO challenge_entry (challenge_id, user_id, name, solved, tiebreak_ms, words) VALUES ($1, $2, $3, $4, $5, $6)`,
      [id, user.id, user.name.slice(0, 20), entry.solved, entry.tiebreakMs, JSON.stringify(entry.words)]);
  }
  return { status: 200, body: { id, curve: c } };
}

export async function getChallenge(db: Pool, id: string, user: User | null) {
  const { rows } = await db.query(
    `SELECT c.id, c.curve, c.quiz_ids, c.created_at, c.creator_id, u.name AS creator_name
     FROM challenge c JOIN "user" u ON u.id = c.creator_id WHERE c.id = $1`, [id]);
  const c = rows[0];
  if (!c) return null;
  const entries = await db.query(
    `SELECT user_id, name, solved, tiebreak_ms, words, finished_at FROM challenge_entry
     WHERE challenge_id = $1 ORDER BY solved DESC, tiebreak_ms DESC, finished_at ASC`, [id]);
  const played = !!user && entries.rows.some((e) => e.user_id === user.id);
  return {
    id: c.id, curve: c.curve, createdAt: c.created_at,
    creator: { name: c.creator_name, me: user?.id === c.creator_id },
    played,
    // Le parole (mai i loro id) solo a chi ha già giocato.
    quizzes: played ? quizzesByIds(c.quiz_ids).map((q) => ({ word: q.word, clue: q.clue })) : undefined,
    entries: entries.rows.map((e) => ({
      name: e.name, solved: e.solved, tiebreakMs: e.tiebreak_ms, me: e.user_id === user?.id,
      // Le parole giocate dagli altri si vedono solo dopo aver giocato.
      words: played ? withoutIds(e.words) : undefined,
    })),
  };
}

/** Gioca una sfida: una sola volta, sul server. Riaprirla (es. dopo un ricaricamento) riprende la stessa partita. */
export async function playChallenge(db: Pool, open: RunOpener, user: User, id: string) {
  const { rows } = await db.query(
    `SELECT c.curve, c.seed, c.quiz_ids, u.name AS creator_name FROM challenge c JOIN "user" u ON u.id = c.creator_id WHERE c.id = $1`, [id]);
  const c = rows[0];
  if (!c) return { status: 404, body: { error: 'not-found' } };
  const prev = await existingRun(db, user.id, 'challenge', id);
  const entry = await db.query('SELECT 1 FROM challenge_entry WHERE challenge_id = $1 AND user_id = $2', [id, user.id]);
  if (prev?.finished || entry.rowCount) return { status: 409, body: { error: 'already-played' } };
  const runId = await openRun(db, open, user, 'challenge', id, { quizIds: c.quiz_ids, seed: Number(c.seed), curve: c.curve }, prev?.id);
  return { status: 200, body: { runId, curve: c.curve, creator: { name: c.creator_name } } };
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
