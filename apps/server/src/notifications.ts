import type { Pool } from 'pg';
import { finalizeNotifications, type AppNotification, type NotificationsResponse } from '@lexfaceoff/game-core';
import type { User } from './challenges';
import { touchProfile } from './friends';
import { duelsToPlay } from './duels';
import { tournamentNotifications } from './tournaments';

type Pending = Omit<AppNotification, 'unread'>;
/** One kind of thing that needs the user's attention. Each feature adds its own source here. */
type Source = (db: Pool, user: User) => Promise<Pending[]>;

/** A live duel invite is only useful while the room is open (same limit as the friends list). */
const DUEL_INVITE_MINUTES = 15;
/** Cap per source, so a flood of invites cannot make the response huge. */
const LIMIT = 30;

const iso = (d: Date | string) => new Date(d).toISOString();

/** Friend requests received and not answered yet. */
const friendRequests: Source = async (db, user) => {
  const { rows } = await db.query(
    `SELECT u.id, u.name, f.created_at FROM friendship f
     JOIN "user" u ON u.id = f.requested_by
     WHERE (f.user_a = $1 OR f.user_b = $1) AND f.status = 'pending' AND f.requested_by <> $1
     ORDER BY f.created_at DESC LIMIT $2`, [user.id, LIMIT]);
  return rows.map((r) => ({ id: `friend:${r.id}`, kind: 'friend-request', at: iso(r.created_at), from: { id: r.id, name: r.name }, ref: r.id }));
};

/** Invites from friends: live duels (short-lived) and challenges not played yet. */
const invites: Source = async (db, user) => {
  const { rows } = await db.query(
    `SELECT i.id, i.kind, i.ref, i.created_at, i.from_user, u.name AS from_name
     FROM invite i JOIN "user" u ON u.id = i.from_user
     WHERE i.to_user = $1 AND (
       (i.kind = 'duel' AND NOT i.seen AND i.created_at > now() - make_interval(mins => $2))
       OR (i.kind = 'challenge' AND NOT EXISTS (SELECT 1 FROM challenge_entry e WHERE e.challenge_id = i.ref AND e.user_id = $1)))
     ORDER BY i.created_at DESC LIMIT $3`, [user.id, DUEL_INVITE_MINUTES, LIMIT]);
  return rows.map((r) => ({
    id: `invite:${r.id}`,
    kind: r.kind === 'duel' ? 'duel-invite' : 'challenge-invite',
    at: iso(r.created_at),
    expiresAt: r.kind === 'duel' ? iso(new Date(new Date(r.created_at).getTime() + DUEL_INVITE_MINUTES * 60_000)) : undefined,
    from: { id: r.from_user, name: r.from_name },
    ref: r.ref,
  }));
};

/** Asynchronous duels where the opponent has played and it's now my turn. */
const duelTurns: Source = async (db, user) => (await duelsToPlay(db, user.id)).map((d) => ({
  id: `duel:${d.id}`, kind: d.challenge ? 'duel-challenge' : 'match-turn', at: d.since, expiresAt: d.expiresAt ?? undefined, from: d.opponent, ref: d.id,
}));

/**
 * Tournament invitations, and matches to play. In a round robin every match opens at once, so
 * matches of the same tournament are grouped into one entry with their count and the nearest deadline.
 */
const tournaments: Source = async (db, user) => {
  const out: Pending[] = [];
  const turns = new Map<string, Pending & { count: number }>();
  for (const n of await tournamentNotifications(db, user)) {
    if (n.kind === 'tournament-invite') {
      out.push({ id: `tournament-invite:${n.tournamentId}`, kind: 'tournament-invite', at: n.at, from: n.from, ref: n.tournamentId, title: n.tournamentName });
      continue;
    }
    const g = turns.get(n.tournamentId);
    if (!g) {
      turns.set(n.tournamentId, {
        id: `tournament-turn:${n.tournamentId}`, kind: 'tournament-turn', at: n.at, expiresAt: n.deadline,
        from: n.opponent, ref: n.tournamentId, title: n.tournamentName, count: 1,
      });
      continue;
    }
    g.count++;
    if (Date.parse(n.at) > Date.parse(g.at)) g.at = n.at;
    if (Date.parse(n.deadline) < Date.parse(g.expiresAt!)) g.expiresAt = n.deadline;
  }
  for (const g of turns.values()) {
    // With several matches the entry is about the tournament, not one opponent.
    out.push(g.count > 1 ? { ...g, from: undefined } : { ...g, count: undefined });
  }
  return out;
};

const SOURCES: Source[] = [friendRequests, invites, duelTurns, tournaments];

export async function listNotifications(db: Pool, user: User): Promise<NotificationsResponse> {
  const [seen, ...lists] = await Promise.all([
    db.query('SELECT notifications_seen_at FROM profile WHERE user_id = $1', [user.id]),
    ...SOURCES.map((s) => s(db, user)),
  ]);
  const seenAt = (seen.rows[0]?.notifications_seen_at as Date | null | undefined) ?? null;
  return finalizeNotifications(lists.flat(), seenAt);
}

/** The panel was opened: everything shown so far stops being "new". */
export async function markNotificationsSeen(db: Pool, user: User) {
  await touchProfile(db, user);
  await db.query('UPDATE profile SET notifications_seen_at = now() WHERE user_id = $1', [user.id]);
  return { status: 200, body: { ok: true } };
}

/**
 * Removes an invite from the panel without acting on it. A dismissed challenge invite also
 * leaves the challenge list; the friend can invite again.
 */
export async function dismissNotification(db: Pool, user: User, id: unknown) {
  const m = typeof id === 'string' ? id.match(/^invite:(\d{1,12})$/) : null;
  if (!m) return { status: 400, body: { error: 'bad-request' } };
  await db.query('DELETE FROM invite WHERE id = $1 AND to_user = $2', [Number(m[1]), user.id]);
  return { status: 200, body: { ok: true } };
}
