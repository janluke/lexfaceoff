import type { Curve, MatchClientMsg, MatchServerMsg } from '@lexfaceoff/game-core';
import { call, getToken } from './api';
import { serverUrl } from './online';

/** Client for asynchronous duels ("in differita"), the level, and the live random-opponent search. */

export interface Level { rating: number; games: number; wins: number; draws: number; losses: number; week: number }
export interface DuelScore { solved: number; tiebreakMs: number; abandoned?: boolean }
export interface DuelOpponent { id: string; name: string; rating: number; solved?: number | null }

/** A duel you can play now: the game on the server (never the words) and who you are playing against. */
export interface DuelStart {
  id: string;
  kind: 'random' | 'friend' | 'challenge';
  curve: Curve;
  /** The game played on the server (see useRunMatch). */
  runId: string;
  /** null while a random duel waits for someone to take it. */
  opponent: DuelOpponent | null;
}

export interface DuelItem {
  id: string;
  kind: 'random' | 'friend' | 'challenge';
  /** cancelled = abandoned by both, or by one before the other started: no result. */
  /** proposed = a challenge waiting for an answer. */
  status: 'proposed' | 'open' | 'finished' | 'declined' | 'expired' | 'cancelled';
  /** You were challenged: you accept or decline. */
  incoming: boolean;
  /** A challenge withdrawn by whoever sent it. */
  cancelledBy: 'me' | 'them' | null;
  opponent: { id: string; name: string; rating: number } | null;
  createdAt: string;
  since: string;
  expiresAt: string | null;
  me: DuelScore | null;
  them: DuelScore | null;
  outcome: 'win' | 'loss' | 'draw' | null;
  delta: number | null;
  /** While open: your level change if you win, draw or lose. */
  stakes: { win: number; draw: number; loss: number } | null;
  inProgress: boolean;
}

/** Outcome and time of one word (the word itself is in `quizzes`, same position). */
export interface PlayedWord { outcome: 'solved' | 'timeout'; ms: number }

export interface DuelDetail extends DuelItem {
  /** The duel's words, once you have played. */
  quizzes?: { word: string; clue: string }[];
  myWords?: PlayedWord[];
  theirWords?: PlayedWord[];
  rating: Omit<Level, 'week'>;
}

/** You are in the queue for a random opponent in differita, since this time. */
export interface Seeking { since: string; rating: number; range: number | null }

export interface MyDuels {
  rating: Level;
  seeking: Seeking | null;
  /** Challenges in differita waiting for an answer, received and sent. */
  challenges: DuelItem[];
  toPlay: DuelItem[];
  waiting: DuelItem[];
  finished: DuelItem[];
}

export interface OnlinePlayer { id: string; name: string; rating: number; friend: boolean }

/** Players online now, closest level first; `range` (± points from yours) filters them. */
export const onlinePlayers = (range: number | null) =>
  call<{ rating: number; players: OnlinePlayer[] }>(`/api/players${range ? `?range=${range}` : ''}`);
/** Challenges a player in differita: they accept or decline; once accepted nobody can cancel. */
export const startChallenge = (to: string) => call<{ id: string }>('/api/duels', { method: 'POST', body: { mode: 'challenge', to } });
export const acceptChallenge = (id: string) => call(`/api/duels/${id}/accept`, { method: 'POST', body: {} });

/** Joining the random queue: paired right away with someone waiting, or waiting for someone to come. */
export type SeekResult = { status: 'paired'; id: string } | { status: 'searching'; seeking: Seeking };

export const myDuels = () => call<MyDuels>('/api/me/duels');
export const getDuel = (id: string) => call<DuelDetail>(`/api/duels/${id}`);
/** Joins the random queue; `range` = level range required (± points), null = automatic. */
export const seekRandomDuel = (range: number | null) => call<SeekResult>('/api/duels', { method: 'POST', body: { mode: 'random', range } });
export const cancelSeek = () => call('/api/duels/seek/cancel', { method: 'POST', body: {} });
export const startFriendDuel = (friendId: string) => call<DuelStart>('/api/duels', { method: 'POST', body: { mode: 'friend', friendId } });
export const playDuel = (id: string) => call<DuelStart>(`/api/duels/${id}/play`, { method: 'POST', body: {} });
/** Declines a friend duel or a challenge, or withdraws a challenge you sent (before it's accepted). */
export const declineDuel = (id: string) => call(`/api/duels/${id}/decline`, { method: 'POST', body: {} });

export type SearchStatus = 'connecting' | 'searching' | 'found' | 'error';

export interface Search {
  accept(): void;
  decline(): void;
  /** Stops searching (closing the screen, "Annulla"). */
  cancel(): void;
}

/**
 * Live random-opponent search. Stays open while the screen is visible; `onStart` receives the room
 * code once both players accept. Reconnects a few times if the network drops while searching.
 */
export function searchOpponent(handlers: {
  onMessage(msg: MatchServerMsg, offset: number): void;
  onError(code: 'unauthorized' | 'disconnected'): void;
}): Search {
  let ws: WebSocket | null = null;
  let done = false;
  let retries = 0;
  let offset = 0;
  const send = (m: MatchClientMsg) => ws?.readyState === 1 && ws.send(JSON.stringify(m));

  const open = async () => {
    const token = await getToken();
    const base = serverUrl();
    if (!token || !base) return handlers.onError('unauthorized');
    if (done) return;
    ws = new WebSocket(`${base.replace(/^http/, 'ws')}/api/matchmaking/ws?token=${encodeURIComponent(token)}`);
    ws.onopen = () => {
      retries = 0;
      send({ t: 'ping', c: Date.now() });
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(String(e.data)) as MatchServerMsg;
      if (msg.t === 'pong') {
        offset = msg.s - (msg.c + (Date.now() - msg.c) / 2);
        return;
      }
      if (msg.t === 'start' || msg.t === 'expired') done = true;
      handlers.onMessage(msg, offset);
    };
    ws.onclose = (e) => {
      if (done) return;
      // The server closes 4000 when the same account searches elsewhere, and 4008 on an expired offer.
      if (e.code === 4000 || e.code === 4008 || e.code === 1000) {
        done = true;
        return;
      }
      if (retries++ < 5) setTimeout(() => void open(), Math.min(4000, 600 * retries));
      else handlers.onError('disconnected');
    };
  };
  void open();

  return {
    accept: () => send({ t: 'accept' }),
    decline() {
      send({ t: 'decline' });
      done = true;
    },
    cancel() {
      done = true;
      ws?.close();
    },
  };
}
