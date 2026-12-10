/**
 * Configurazione di Better Auth condivisa da Worker e script di migrazione.
 * Niente import relativi: lo script la carica direttamente con Node.
 */
import type { BetterAuthOptions } from 'better-auth';
import { anonymous } from 'better-auth/plugins/anonymous';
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
    socialProviders: env.google ? { google: env.google } : {},
    plugins: [
      // Ospiti: si gioca subito, l'account vero si crea dopo (le sfide giocate restano).
      anonymous({
        generateName: () => `Ospite ${Math.floor(100 + Math.random() * 900)}`,
        onLinkAccount: async ({ anonymousUser, newUser }) => {
          const from = anonymousUser.user.id;
          const to = newUser.user.id;
          await pool.query('UPDATE challenge SET creator_id = $2 WHERE creator_id = $1', [from, to]);
          await pool.query(
            `UPDATE challenge_entry SET user_id = $2 WHERE user_id = $1
             AND challenge_id NOT IN (SELECT challenge_id FROM challenge_entry WHERE user_id = $2)`,
            [from, to],
          );
        },
      }),
      // App native e web usano un token (header Authorization), niente cookie tra domini.
      bearer(),
    ],
  };
}
