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

/** What friends see: online, in a live duel, or offline (also when the status is hidden). */
export type PresenceStatus = 'online' | 'playing' | 'offline';

export interface FriendPresence {
  status: PresenceStatus;
  /** When an offline friend was last online (ISO), unless they hide their status. */
  lastSeen?: string | null;
}

export type InviteCloseReason = 'accepted' | 'declined' | 'cancelled';

/** Messages from the server to the app. */
export type LiveEvent =
  /** Full snapshot of which friends are online (sent on connect and on `sync`). */
  | { t: 'presence-all'; friends: Record<string, FriendPresence> }
  /** A friend's presence changed. */
  | { t: 'presence'; id: string; presence: FriendPresence }
  /** A friend invited you. */
  | { t: 'invite'; invite: LiveInvite }
  /** An invite you sent or received is no longer open. */
  | { t: 'invite-closed'; id: number; ref: string; reason: InviteCloseReason; by: LivePerson }
  /** Your friends list changed (request, acceptance, removal, block). */
  | { t: 'friends' }
  /** Your duels in differita changed (e.g. you were paired with a random opponent). */
  | { t: 'duels' };

/** Messages from the app to the server. Plain-text "ping" is also accepted as a keep-alive. */
export type LiveClientMsg = { t: 'sync' };

/** Keep-alive exchanged as plain text, answered without waking the Durable Object. */
export const LIVE_PING = 'ping';
export const LIVE_PONG = 'pong';
