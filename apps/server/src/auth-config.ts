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
    user: {
      additionalFields: {
        // "AAAA-MM-GG", dichiarata all'iscrizione; serve per il video (solo 18+). Non si può cambiare dopo.
        birthDate: { type: 'string', required: false, input: true },
      },
    },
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
          // Amici, codice amico e inviti passano al nuovo account (le righe dell'ospite spariscono con lui).
          await pool.query(
            `UPDATE profile SET user_id = $2 WHERE user_id = $1 AND NOT EXISTS (SELECT 1 FROM profile WHERE user_id = $2)`,
            [from, to],
          );
          await pool.query(
            `INSERT INTO friendship (user_a, user_b, requested_by, status, created_at)
             SELECT LEAST(o.other, $2), GREATEST(o.other, $2), CASE WHEN o.requested_by = $1 THEN $2 ELSE o.requested_by END, o.status, o.created_at
             FROM (SELECT CASE WHEN user_a = $1 THEN user_b ELSE user_a END AS other, requested_by, status, created_at
                   FROM friendship WHERE user_a = $1 OR user_b = $1) o
             WHERE o.other <> $2
             ON CONFLICT (user_a, user_b) DO NOTHING`,
            [from, to],
          );
          await pool.query(
            `INSERT INTO invite (from_user, to_user, kind, ref, created_at, seen)
             SELECT CASE WHEN from_user = $1 THEN $2 ELSE from_user END, CASE WHEN to_user = $1 THEN $2 ELSE to_user END, kind, ref, created_at, seen
             FROM invite WHERE (from_user = $1 OR to_user = $1) AND from_user <> $2 AND to_user <> $2
             ON CONFLICT DO NOTHING`,
            [from, to],
          );
        },
      }),
      // App native e web usano un token (header Authorization), niente cookie tra domini.
      bearer(),
    ],
  };
}
