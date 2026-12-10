import type { Pool } from 'pg';
import { isAdult } from '@lexfaceoff/game-core';
import type { User } from './challenges';

const REASONS = ['inappropriate', 'minor', 'harassment', 'other'] as const;

/** Blocca un giocatore: toglie l'amicizia e gli inviti, impedisce nuove richieste e il video. */
export async function blockUser(db: Pool, user: User, other: string) {
  if (other === user.id) return { status: 400, body: { error: 'self' } };
  await db.query('INSERT INTO block (blocker, blocked) VALUES ($1, $2) ON CONFLICT DO NOTHING', [user.id, other]);
  const [a, b] = user.id < other ? [user.id, other] : [other, user.id];
  await db.query('DELETE FROM friendship WHERE user_a = $1 AND user_b = $2', [a, b]);
  await db.query('DELETE FROM invite WHERE (from_user = $1 AND to_user = $2) OR (from_user = $2 AND to_user = $1)', [user.id, other]);
  return { status: 200, body: { ok: true } };
}

export async function unblockUser(db: Pool, user: User, other: string) {
  await db.query('DELETE FROM block WHERE blocker = $1 AND blocked = $2', [user.id, other]);
  return { status: 200, body: { ok: true } };
}

export async function listBlocked(db: Pool, user: User) {
  const { rows } = await db.query('SELECT b.blocked AS id, u.name FROM block b JOIN "user" u ON u.id = b.blocked WHERE b.blocker = $1', [user.id]);
  return rows as { id: string; name: string }[];
}

/** Segnalazione (finisce in una coda da controllare a mano); blocca anche il giocatore. */
export async function reportUser(db: Pool, user: User, other: string, body: { reason?: unknown; context?: unknown }) {
  const reason = REASONS.includes(body.reason as (typeof REASONS)[number]) ? String(body.reason) : 'other';
  const context = typeof body.context === 'string' ? body.context.slice(0, 500) : null;
  const exists = await db.query('SELECT 1 FROM "user" WHERE id = $1', [other]);
  if (!exists.rowCount) return { status: 404, body: { error: 'not-found' } };
  await db.query('INSERT INTO report (reporter, reported, reason, context) VALUES ($1, $2, $3, $4)', [user.id, other, reason, context]);
  await blockUser(db, user, other);
  return { status: 200, body: { ok: true } };
}

export async function isBlockedEitherWay(db: Pool, x: string, y: string): Promise<boolean> {
  const r = await db.query('SELECT 1 FROM block WHERE (blocker = $1 AND blocked = $2) OR (blocker = $2 AND blocked = $1)', [x, y]);
  return !!r.rowCount;
}

export type VideoDenied = 'guest' | 'age' | 'not-friends' | 'blocked';

/** Il video è permesso solo tra due account registrati, maggiorenni, amici e senza blocchi. */
export async function videoAllowed(db: Pool, x: string, y: string): Promise<{ ok: true } | { ok: false; reason: VideoDenied }> {
  const { rows } = await db.query('SELECT id, "isAnonymous" AS anon, "birthDate" AS birth FROM "user" WHERE id = ANY($1)', [[x, y]]);
  if (rows.length !== 2 || rows.some((r) => r.anon)) return { ok: false, reason: 'guest' };
  if (rows.some((r) => !isAdult(r.birth))) return { ok: false, reason: 'age' };
  if (await isBlockedEitherWay(db, x, y)) return { ok: false, reason: 'blocked' };
  const [a, b] = x < y ? [x, y] : [y, x];
  const f = await db.query(`SELECT 1 FROM friendship WHERE user_a = $1 AND user_b = $2 AND status = 'accepted'`, [a, b]);
  return f.rowCount ? { ok: true } : { ok: false, reason: 'not-friends' };
}

/** Il proprio stato per il video (per spiegarlo nell'interfaccia). */
export async function myVideoStatus(db: Pool, user: User): Promise<{ ok: boolean; reason?: 'guest' | 'age' }> {
  const { rows } = await db.query('SELECT "isAnonymous" AS anon, "birthDate" AS birth FROM "user" WHERE id = $1', [user.id]);
  const r = rows[0];
  if (!r || r.anon) return { ok: false, reason: 'guest' };
  if (!isAdult(r.birth)) return { ok: false, reason: 'age' };
  return { ok: true };
}
