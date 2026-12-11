import type { BetterAuthOptions } from 'better-auth';
import { ageOn, defaultAvatarColor, isAvatarColor, normalizeUsername, usernameKey } from '@lexfaceoff/game-core';
import type { User } from './challenges';

/** Fields Better Auth returns for our users (see auth-config.ts additionalFields). */
export interface SessionUser {
  id: string;
  name: string;
  email: string;
  birthDate?: string | null;
  avatarColor?: string | null;
}

interface AuthApi {
  api: { getSession(o: { headers: Headers }): Promise<{ user: SessionUser } | null> };
}

export type AccountCheck =
  | { ok: true; user: User; account: SessionUser }
  | { ok: false; status: 401 | 403; error: 'unauthorized' | 'profile-incomplete' };

/**
 * The profile is complete once the player has chosen a username and given the birth date.
 * Google sign-ups start without both: Google is asked only for the email, never the real name.
 */
export const profileComplete = (u: SessionUser) => ageOn(u.birthDate) !== null && normalizeUsername(u.name) !== null;

/**
 * Placeholder name of an account created with Google until the player picks a username.
 * The "~" makes it an invalid username, so the profile counts as incomplete; random so it stays unique.
 */
export const pendingUsername = () => `~${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

type Db = { query: (q: string, p: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> };

/** True when no other account uses this username (case-insensitive). */
export async function usernameAvailable(db: Db, name: string, exceptUserId?: string): Promise<boolean> {
  const { rows } = await db.query('SELECT 1 FROM "user" WHERE lower(name) = $1 AND id <> $2 LIMIT 1', [usernameKey(name), exceptUserId ?? '']);
  return rows.length === 0;
}

/**
 * Every online feature needs a registered account with a complete profile: there are no guests.
 * 401 `unauthorized` = not signed in; 403 `profile-incomplete` = signed in, birth date missing.
 */
export async function requireAccount(auth: AuthApi, headers: Headers): Promise<AccountCheck> {
  const session = await auth.api.getSession({ headers });
  if (!session) return { ok: false, status: 401, error: 'unauthorized' };
  const u = session.user;
  if (!profileComplete(u)) return { ok: false, status: 403, error: 'profile-incomplete' };
  return { ok: true, user: { id: u.id, name: u.name }, account: u };
}

type Body = Record<string, unknown>;
export type GuardResult = { status: 400; error: string } | null;

/**
 * Validates profile fields before Better Auth handles sign-up and profile updates.
 * The birth date is mandatory at email sign-up and can be set only once afterwards
 * (for accounts created with Google), so it cannot be changed to unlock the video.
 */
export async function guardAuthRequest(path: string, body: Body, current: () => Promise<SessionUser | null>,
  available: (name: string, exceptUserId?: string) => Promise<boolean>): Promise<GuardResult> {
  const signUp = path === '/api/auth/sign-up/email';
  if (!signUp && path !== '/api/auth/update-user') return null;
  if (signUp || 'name' in body) {
    const name = normalizeUsername(body.name);
    if (!name) return { status: 400, error: 'name-invalid' };
    const me = signUp ? null : await current();
    if (!(await available(name, me?.id))) return { status: 400, error: 'name-taken' };
  }
  if ('avatarColor' in body && !isAvatarColor(body.avatarColor)) return { status: 400, error: 'avatar-invalid' };
  if (signUp || 'birthDate' in body) {
    if (ageOn(typeof body.birthDate === 'string' ? body.birthDate : null) === null) return { status: 400, error: 'birthdate-invalid' };
    if (!signUp) {
      const me = await current();
      if (me && ageOn(me.birthDate) !== null) return { status: 400, error: 'birthdate-locked' };
    }
  }
  for (const key of ['isAnonymous', 'emailVerified']) if (key in body) return { status: 400, error: 'field-not-allowed' };
  return null;
}

export interface OnlineStats {
  /** Online games played (asynchronous challenges with a saved result). */
  games: number;
  /** Words solved in those games. */
  solved: number;
  /** Average time to solve a word, in milliseconds (null before the first solved word). */
  avgSolveMs: number | null;
}

/** Profile statistics from the games saved on the server. */
export async function onlineStats(db: Db, user: User): Promise<OnlineStats> {
  const { rows } = await db.query(
    `SELECT count(*)::int AS games, coalesce(sum(e.solved), 0)::int AS solved,
       (SELECT round(avg((w->>'ms')::int))::int FROM challenge_entry x, jsonb_array_elements(x.words) w
        WHERE x.user_id = $1 AND w->>'outcome' = 'solved') AS avg_ms
     FROM challenge_entry e WHERE e.user_id = $1`, [user.id]);
  const r = rows[0] ?? {};
  return { games: Number(r.games ?? 0), solved: Number(r.solved ?? 0), avgSolveMs: r.avg_ms == null ? null : Number(r.avg_ms) };
}

/** Database hooks added to the Better Auth options in the Worker. */
export const profileHooks: BetterAuthOptions['databaseHooks'] = {
  user: {
    create: {
      before: async (user) => ({
        data: {
          ...user,
          // Email sign-ups were validated by guardAuthRequest; Google ones get a placeholder to replace.
          name: normalizeUsername(user.name) ?? pendingUsername(),
          avatarColor: isAvatarColor(user.avatarColor) ? user.avatarColor : defaultAvatarColor(user.email ?? user.name ?? ''),
        },
      }),
    },
    update: {
      before: async (data) => ({ data: typeof data.name === 'string' ? { ...data, name: normalizeUsername(data.name) ?? pendingUsername() } : data }),
    },
  },
};
