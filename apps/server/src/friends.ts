import type { Pool } from 'pg';
import { isChallengeable } from './players';
import type { FriendPresence } from '@lexfaceoff/game-core';
import type { User } from './challenges';

/** Un invito a un duello scade presto: la stanza è "adesso". */
const DUEL_INVITE_MINUTES = 15;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const pair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);

function newCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(7));
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

/** Crea il profilo se manca, aggiorna "visto ora" e restituisce il codice amico. */
export async function touchProfile(db: Pool, user: User): Promise<string> {
  for (let i = 0; i < 5; i++) {
    const { rows } = await db.query(
      `INSERT INTO profile (user_id, friend_code) VALUES ($1, $2)
       ON CONFLICT (user_id) DO UPDATE SET last_seen = now() RETURNING friend_code`, [user.id, newCode()]).catch((e) => {
      if (e.code === '23505') return { rows: [] as { friend_code: string }[] }; // codice già usato: riprova
      throw e;
    });
    if (rows[0]) return rows[0].friend_code;
  }
  throw new Error('code');
}

/**
 * Friends, requests and open invites. `isOnline` gives live presence (UserHub); without it nobody is shown online.
 */
export async function friendsOverview(db: Pool, user: User, presence: () => Promise<Record<string, FriendPresence>> = async () => ({})) {
  const code = await touchProfile(db, user);
  const { rows } = await db.query(
    `SELECT CASE WHEN f.user_a = $1 THEN f.user_b ELSE f.user_a END AS id, u.name, f.status, f.requested_by = $1 AS sent
     FROM friendship f
     JOIN "user" u ON u.id = CASE WHEN f.user_a = $1 THEN f.user_b ELSE f.user_a END
     WHERE f.user_a = $1 OR f.user_b = $1
     ORDER BY u.name`, [user.id]);
  const accepted = rows.filter((r) => r.status === 'accepted');
  const live = await presence();
  const me = await db.query('SELECT hide_presence FROM profile WHERE user_id = $1', [user.id]);
  const invites = await db.query(
    `SELECT i.id, i.kind, i.ref, i.created_at, i.from_user, u.name AS from_name,
       (i.kind = 'challenge' AND EXISTS (SELECT 1 FROM challenge_entry e WHERE e.challenge_id = i.ref AND e.user_id = $1)) AS done
     FROM invite i JOIN "user" u ON u.id = i.from_user
     WHERE i.to_user = $1 AND (i.kind = 'challenge' OR (NOT i.seen AND i.created_at > now() - make_interval(mins => $2)))
     ORDER BY i.created_at DESC LIMIT 30`, [user.id, DUEL_INVITE_MINUTES]);
  return {
    code,
    hidePresence: !!me.rows[0]?.hide_presence,
    // Online friends first, then by name.
    friends: accepted.map((r) => {
      const p = live[r.id] ?? { status: 'offline' as const, lastSeen: null };
      return { id: r.id, name: r.name, online: p.status !== 'offline', presence: p };
    }).sort((a, b) => Number(b.online) - Number(a.online)),
    incoming: rows.filter((r) => r.status === 'pending' && !r.sent).map((r) => ({ id: r.id, name: r.name })),
    outgoing: rows.filter((r) => r.status === 'pending' && r.sent).map((r) => ({ id: r.id, name: r.name })),
    invites: invites.rows.filter((r) => !r.done).map((r) => ({
      id: Number(r.id), kind: r.kind as 'challenge' | 'duel', ref: r.ref, from: { id: r.from_user, name: r.from_name }, at: r.created_at,
    })),
  };
}

/** Richiesta d'amicizia con il codice; se l'altro l'aveva già chiesta, diventa amicizia. */
export async function addFriend(db: Pool, user: User, code: unknown) {
  const c = String(code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const { rows } = await db.query('SELECT user_id FROM profile WHERE friend_code = $1', [c]);
  const other = rows[0]?.user_id as string | undefined;
  if (!other) return { status: 404, body: { error: 'not-found' } };
  if (other === user.id) return { status: 400, body: { error: 'self' } };
  // Con un blocco di mezzo il codice risulta inesistente (non si rivela il blocco).
  const blocked = await db.query('SELECT 1 FROM block WHERE (blocker = $1 AND blocked = $2) OR (blocker = $2 AND blocked = $1)', [user.id, other]);
  if (blocked.rowCount) return { status: 404, body: { error: 'not-found' } };
  const [a, b] = pair(user.id, other);
  const r = await db.query(
    `INSERT INTO friendship (user_a, user_b, requested_by, status) VALUES ($1, $2, $3, 'pending')
     ON CONFLICT (user_a, user_b) DO UPDATE SET status = 'accepted'
       WHERE friendship.status = 'pending' AND friendship.requested_by <> $3
     RETURNING status`, [a, b, user.id]);
  const status = r.rows[0]?.status ?? (await db.query('SELECT status FROM friendship WHERE user_a = $1 AND user_b = $2', [a, b])).rows[0]?.status;
  return { status: 200, body: { status }, other };
}

export async function acceptFriend(db: Pool, user: User, other: string) {
  const [a, b] = pair(user.id, other);
  const r = await db.query(
    `UPDATE friendship SET status = 'accepted' WHERE user_a = $1 AND user_b = $2 AND status = 'pending' AND requested_by = $3`, [a, b, other]);
  return r.rowCount ? { status: 200, body: { status: 'accepted' } } : { status: 404, body: { error: 'not-found' } };
}

/** Rifiuta una richiesta, annulla la propria o toglie un amico. */
export async function removeFriend(db: Pool, user: User, other: string) {
  const [a, b] = pair(user.id, other);
  await db.query('DELETE FROM friendship WHERE user_a = $1 AND user_b = $2', [a, b]);
  await db.query('DELETE FROM invite WHERE (from_user = $1 AND to_user = $2) OR (from_user = $2 AND to_user = $1)', [user.id, other]);
  return { status: 200, body: { ok: true } };
}

export async function areFriends(db: Pool, x: string, y: string): Promise<boolean> {
  const [a, b] = pair(x, y);
  const r = await db.query(`SELECT 1 FROM friendship WHERE user_a = $1 AND user_b = $2 AND status = 'accepted'`, [a, b]);
  return !!r.rowCount;
}

/** Invita amici a una sfida (id) o a un duello (codice stanza). */
export interface SentInvites { kind: 'challenge' | 'duel'; ref: string; created: { id: number; to: string; at: string }[] }

export async function sendInvites(db: Pool, user: User, body: { to?: unknown; kind?: unknown; ref?: unknown })
  : Promise<{ status: number; body: Record<string, unknown>; sent?: SentInvites }> {
  const kind: SentInvites['kind'] | null = body.kind === 'duel' ? 'duel' : body.kind === 'challenge' ? 'challenge' : null;
  const ref = typeof body.ref === 'string' ? body.ref.slice(0, 32) : '';
  const to = Array.isArray(body.to) ? body.to.filter((x): x is string => typeof x === 'string').slice(0, 50) : [];
  if (!kind || !ref || !to.length) return { status: 400, body: { error: 'bad-request' } };
  if (kind === 'challenge') {
    const c = await db.query('SELECT 1 FROM challenge WHERE id = $1', [ref]);
    if (!c.rowCount) return { status: 404, body: { error: 'not-found' } };
  }
  const created: { id: number; to: string; at: string }[] = [];
  for (const other of to) {
    // Live duels can also challenge a player from the online list ("Sfida un giocatore"), not only friends.
    if (!(await areFriends(db, user.id, other)) && !(kind === 'duel' && (await isChallengeable(db, user.id, other)))) continue;
    const r = await db.query(
      `INSERT INTO invite (from_user, to_user, kind, ref) VALUES ($1, $2, $3, $4)
       ON CONFLICT (from_user, to_user, kind, ref) DO UPDATE SET created_at = now(), seen = false
       RETURNING id, created_at`, [user.id, other, kind, ref]);
    if (r.rows[0]) created.push({ id: Number(r.rows[0].id), to: other, at: r.rows[0].created_at });
  }
  return { status: 200, body: { sent: created.length, invites: created.map(({ id, to }) => ({ id, to })) }, sent: { kind, ref, created } };
}

/**
 * Closes an invite: the recipient accepts or declines it, the sender cancels it.
 * Returns the other person to notify, or null if the invite does not exist for this user.
 */
export async function closeInvite(db: Pool, user: User, id: number, action: 'accept' | 'decline' | 'cancel') {
  const mine = action === 'cancel' ? 'from_user' : 'to_user';
  const other = action === 'cancel' ? 'to_user' : 'from_user';
  const sql = action === 'cancel'
    ? `DELETE FROM invite WHERE id = $1 AND ${mine} = $2 RETURNING ${other} AS other, ref`
    : `UPDATE invite SET seen = true WHERE id = $1 AND ${mine} = $2 RETURNING ${other} AS other, ref`;
  const { rows } = await db.query(sql, [id, user.id]);
  return rows[0] ? { other: rows[0].other as string, ref: rows[0].ref as string } : null;
}

/** Invito aperto: quelli ai duelli spariscono dall'elenco. */
export async function markInviteSeen(db: Pool, user: User, id: number) {
  await db.query('UPDATE invite SET seen = true WHERE id = $1 AND to_user = $2', [id, user.id]);
  return { status: 200, body: { ok: true } };
}

/** Hides or shows the own online status (the caller tells the UserHub). */
export async function setHidePresence(db: Pool, user: User, hidden: unknown) {
  if (typeof hidden !== 'boolean') return { status: 400, body: { error: 'bad-request' } };
  await touchProfile(db, user);
  await db.query('UPDATE profile SET hide_presence = $2 WHERE user_id = $1', [user.id, hidden]);
  return { status: 200, body: { hidden } };
}
