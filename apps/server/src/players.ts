/**
 * Players you can challenge: who is online right now (live channel open), with their level.
 * Hidden status keeps you out of the list, blocks hide both ways.
 */
import type { Pool } from 'pg';
import { DEFAULT_RATING } from '@lexfaceoff/game-core';
import type { User } from './challenges';
import { getRating } from './duels';

export interface OnlinePlayer {
  id: string;
  name: string;
  rating: number;
  friend: boolean;
}

/** Online players closest to your level first; `range` (± points) keeps only those within it. */
export async function onlinePlayers(db: Pool, user: User, range: number | null): Promise<{ rating: number; players: OnlinePlayer[] }> {
  const me = await getRating(db, user.id);
  const { rows } = await db.query(
    `SELECT u.id, u.name, coalesce(r.rating, ${DEFAULT_RATING}) AS rating,
       EXISTS (SELECT 1 FROM friendship f WHERE f.status = 'accepted'
         AND ((f.user_a = $1 AND f.user_b = u.id) OR (f.user_b = $1 AND f.user_a = u.id))) AS friend
     FROM online_player o JOIN "user" u ON u.id = o.user_id
     LEFT JOIN profile p ON p.user_id = u.id
     LEFT JOIN player_rating r ON r.user_id = u.id
     WHERE NOT coalesce(p.hide_presence, false) AND u.id <> $1
       AND NOT EXISTS (SELECT 1 FROM block WHERE (blocker = $1 AND blocked = u.id) OR (blocker = u.id AND blocked = $1))
       AND ($3::int IS NULL OR abs(coalesce(r.rating, ${DEFAULT_RATING}) - $2) <= $3)
     ORDER BY abs(coalesce(r.rating, ${DEFAULT_RATING}) - $2), u.name
     LIMIT 100`, [user.id, me.rating, range]);
  return { rating: me.rating, players: rows as OnlinePlayer[] };
}

/** May `user` send a live invite to `other` who is not a friend? Only if they are listed (online, visible, no block). */
export async function isChallengeable(db: Pool, userId: string, other: string): Promise<boolean> {
  const { rowCount } = await db.query(
    `SELECT 1 FROM online_player o LEFT JOIN profile p ON p.user_id = o.user_id
     WHERE o.user_id = $2 AND NOT coalesce(p.hide_presence, false)
       AND NOT EXISTS (SELECT 1 FROM block WHERE (blocker = $1 AND blocked = $2) OR (blocker = $2 AND blocked = $1))`, [userId, other]);
  return !!rowCount;
}
