/**
 * Better Auth configuration shared by the Worker and the migration script.
 * No imports from the workspace: the script loads this file directly with Node.
 * Runtime-only parts (name cleanup, default avatar color) are in account.ts (profileHooks).
 */
import type { BetterAuthOptions } from 'better-auth';
import { bearer } from 'better-auth/plugins/bearer';
import type { Pool } from 'pg';

export interface AuthEnv {
  secret: string;
  baseURL: string;
  trustedOrigins: string[];
  google?: { clientId: string; clientSecret: string };
}

export function authOptions(pool: Pool, env: AuthEnv): BetterAuthOptions {
  return {
    database: pool,
    secret: env.secret,
    baseURL: env.baseURL,
    basePath: '/api/auth',
    trustedOrigins: env.trustedOrigins,
    emailAndPassword: { enabled: true, minPasswordLength: 8 },
    user: {
      additionalFields: {
        // "YYYY-MM-DD", declared at sign-up (or right after a Google sign-up) and never changed:
        // video is for adults only. Validated in account.ts before Better Auth sees the request.
        birthDate: { type: 'string', required: false, input: true },
        // Key from AVATAR_COLORS (game-core): the avatar is the initial on this color.
        avatarColor: { type: 'string', required: false, input: true },
      },
      // Deleting the account removes everything linked to it (ON DELETE CASCADE in migrations/).
      // Email accounts confirm with the password, Google accounts need a recent sign-in.
      deleteUser: { enabled: true },
    },
    socialProviders: env.google ? {
      google: {
        ...env.google,
        // Only the email: no real name or photo. Players pick a unique username right after (account.ts).
        disableDefaultScope: true,
        scope: ['openid', 'email'],
        mapProfileToUser: () => ({ name: '', image: undefined }),
      },
    } : {},
    plugins: [
      // Native and web apps send a token (Authorization header) rather than cross-domain cookies.
      bearer(),
    ],
  };
}
