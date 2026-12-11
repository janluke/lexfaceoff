/**
 * Per-user live channel (one WebSocket per open app): friends' presence and real-time invites.
 * The server side is the UserHub Durable Object; these are the messages it exchanges with the app.
 */

export interface LivePerson { id: string; name: string }

export interface LiveInvite {
  id: number;
  kind: 'challenge' | 'duel';
  /** Room code (duel) or challenge id. */
  ref: string;
  from: LivePerson;
  at: string;
}

export type InviteCloseReason = 'accepted' | 'declined' | 'cancelled';

/** Messages from the server to the app. */
export type LiveEvent =
  /** Full snapshot of which friends are online (sent on connect and on `sync`). */
  | { t: 'presence-all'; online: Record<string, boolean> }
  /** A friend went online or offline. */
  | { t: 'presence'; id: string; online: boolean }
  /** A friend invited you. */
  | { t: 'invite'; invite: LiveInvite }
  /** An invite you sent or received is no longer open. */
  | { t: 'invite-closed'; id: number; ref: string; reason: InviteCloseReason; by: LivePerson }
  /** Your friends list changed (request, acceptance, removal, block). */
  | { t: 'friends' };

/** Messages from the app to the server. Plain-text "ping" is also accepted as a keep-alive. */
export type LiveClientMsg = { t: 'sync' };

/** Keep-alive exchanged as plain text, answered without waking the Durable Object. */
export const LIVE_PING = 'ping';
export const LIVE_PONG = 'pong';
