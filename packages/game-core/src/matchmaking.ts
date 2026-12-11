/** Protocol of the live random-opponent search (server: apps/server/src/matchmaker.ts). */

/** Time both players have to accept a proposed opponent. */
export const ACCEPT_MS = 10_000;

/** Messages from the client. */
export type MatchClientMsg = { t: 'accept' } | { t: 'decline' } | { t: 'ping'; c: number };

/** Messages to the client. */
export type MatchServerMsg =
  | { t: 'searching'; since: number; serverNow: number }
  | { t: 'found'; opponent: { name: string; rating: number }; deadline: number; serverNow: number }
  | { t: 'opponent-accepted' }
  /** The opponent declined or didn't answer in time: back in the queue. */
  | { t: 'requeued' }
  /** You didn't accept in time: the search ends. */
  | { t: 'expired' }
  | { t: 'start'; code: string }
  | { t: 'pong'; c: number; s: number }
  | { t: 'error'; code: 'busy' | 'bad-request' };
