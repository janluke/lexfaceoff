export interface Env {
  DUEL_ROOM: DurableObjectNamespace;
  /** One per game in differita played on the server (see runs.ts). */
  SOLO_RUN: DurableObjectNamespace;
  /** Live random-opponent search (one instance). */
  MATCHMAKER: DurableObjectNamespace;
  /** One live hub per user: presence and real-time invites. */
  USER_HUB: DurableObjectNamespace<import('./live').UserHub>;
  /** File dell'app web (apps/game/dist), se il Worker la serve. */
  ASSETS?: Fetcher;
  /** Postgres (Neon in produzione, locale in sviluppo) tramite Hyperdrive. */
  HYPERDRIVE: Hyperdrive;
  /** Origini web ammesse, separate da virgola, o "*". */
  ALLOWED_ORIGINS: string;
  /** Segreto di Better Auth (wrangler secret put BETTER_AUTH_SECRET). */
  BETTER_AUTH_SECRET: string;
  /** URL pubblico del Worker (per Better Auth). */
  PUBLIC_URL: string;
  /** TURN di Cloudflare Realtime (facoltativo: senza, solo STUN). */
  TURN_KEY_ID?: string;
  TURN_KEY_API_TOKEN?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}
