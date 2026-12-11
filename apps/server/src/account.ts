import type { BetterAuthOptions } from 'better-auth';
import { ageOn, defaultAvatarColor, isAvatarColor, NAME_MAX_LENGTH, normalizeName } from '@lexfaceoff/game-core';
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

/** The profile is complete once the birth date is known (Google sign-ups must still add it). */
export const profileComplete = (u: SessionUser) => ageOn(u.birthDate) !== null;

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
export async function guardAuthRequest(path: string, body: Body, current: () => Promise<SessionUser | null>): Promise<GuardResult> {
  const signUp = path === '/api/auth/sign-up/email';
  if (!signUp && path !== '/api/auth/update-user') return null;
  if ((signUp || 'name' in body) && !normalizeName(body.name)) return { status: 400, error: 'name-invalid' };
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
export async function onlineStats(db: { query: (q: string, p: unknown[]) => Promise<{ rows: Record<string, unknown>[] }> }, user: User): Promise<OnlineStats> {
  const { rows } = await db.query(
    `SELECT count(*)::int AS games, coalesce(sum(e.solved), 0)::int AS solved,
       (SELECT round(avg((w->>'ms')::int))::int FROM challenge_entry x, jsonb_array_elements(x.words) w
        WHERE x.user_id = $1 AND w->>'outcome' = 'solved') AS avg_ms
     FROM challenge_entry e WHERE e.user_id = $1`, [user.id]);
  const r = rows[0] ?? {};
  return { games: Number(r.games ?? 0), solved: Number(r.solved ?? 0), avgSolveMs: r.avg_ms == null ? null : Number(r.avg_ms) };
}

/** Google display names can be long or odd: keep them within the in-game name rules. */
export function cleanName(name: unknown): string {
  if (typeof name !== 'string') return 'Giocatore';
  return normalizeName(name) ?? normalizeName([...name.trim().replace(/\s+/g, ' ')].slice(0, NAME_MAX_LENGTH).join('').trim()) ?? 'Giocatore';
}

/** Database hooks added to the Better Auth options in the Worker. */
export const profileHooks: BetterAuthOptions['databaseHooks'] = {
  user: {
    create: {
      before: async (user) => ({
        data: {
          ...user,
          name: cleanName(user.name),
          avatarColor: isAvatarColor(user.avatarColor) ? user.avatarColor : defaultAvatarColor(user.email ?? user.name ?? ''),
        },
      }),
    },
    update: {
      before: async (data) => ({ data: typeof data.name === 'string' ? { ...data, name: cleanName(data.name) } : data }),
    },
  },
};
