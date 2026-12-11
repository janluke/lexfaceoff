/**
 * Stanza di duello online tra due giocatori: logica pura, senza rete.
 * Il server (Durable Object) la usa come unica fonte di verità; i test la usano direttamente.
 */
import { buildDeck, type Curve } from './deck';
import {
  createMatch, forfeit, nextDeadline, startMatch, submit, tick,
  type Deck, type GameQuiz, type MatchState, type SubmitResult,
} from './match-state';

export interface RoomPlayer {
  pid: string;
  name: string;
  connected: boolean;
  ready: boolean;
  /** Il giocatore vuole il video (spento di default). */
  wantsVideo?: boolean;
  /** Id dell'account, se il giocatore è entrato con l'account (verificato dal server). Serve per segnalare o bloccare. */
  uid?: string;
}

export interface RoomSnapshot {
  code: string;
  curve: Curve;
  players: RoomPlayer[];
  match: MatchState | null;
  /** Parametri del mazzo della partita in corso. */
  deckSeed: number;
  games: number;
  /** Video attivo: entrambi lo vogliono e il server l'ha permesso (amici, maggiorenni, nessun blocco). */
  videoActive?: boolean;
  /** Perché il server non permette il video, se l'ha negato. */
  videoDenied?: string | null;
  /** Room created by the live random matchmaking: players are strangers, so there is no video. */
  random?: boolean;
}

/** Messaggi dal client al server. */
export type ClientMsg =
  | { t: 'hello'; pid: string; name: string }
  | { t: 'ready' }
  | { t: 'submit'; text: string }
  | { t: 'quit' }
  | { t: 'ping'; c: number }
  | { t: 'video'; on: boolean }
  /** Messaggi WebRTC (offerta, risposta, candidati) da girare all'altro giocatore. */
  | { t: 'rtc'; data: unknown };

/** Messaggi dal server al client. */
export type ServerMsg =
  | { t: 'room'; room: RoomSnapshot; you: number; serverNow: number }
  | { t: 'answer'; result: SubmitResult; serverNow: number }
  | { t: 'pong'; c: number; s: number }
  | { t: 'rtc'; data: unknown }
  | { t: 'error'; code: 'full' | 'bad-request' | 'not-found' };

export const MAX_NAME = 20;

export class Room {
  private deckCache: { seed: number; deck: Deck } | null = null;

  constructor(private pool: readonly GameQuiz[], public snap: RoomSnapshot, private random: () => number = Math.random) {}

  static create(pool: readonly GameQuiz[], code: string, curve: Curve = 'progressiva', random?: () => number, opts: { random?: boolean } = {}): Room {
    return new Room(pool, { code, curve, players: [], match: null, deckSeed: 0, games: 0, ...(opts.random ? { random: true } : {}) }, random);
  }

  private get deck(): Deck {
    const seed = this.snap.deckSeed;
    if (this.deckCache?.seed !== seed) this.deckCache = { seed, deck: buildDeck(this.pool, seed, this.snap.curve) };
    return this.deckCache.deck;
  }

  indexOf(pid: string): number {
    return this.snap.players.findIndex((p) => p.pid === pid);
  }

  /** Entra (o rientra) nella stanza. Restituisce l'indice del giocatore o null se piena. */
  join(pid: string, name: string, uid?: string): number | null {
    const clean = name.trim().slice(0, MAX_NAME) || 'Giocatore';
    const i = this.indexOf(pid);
    if (i >= 0) {
      this.snap.players[i] = { ...this.snap.players[i]!, name: this.snap.match ? this.snap.players[i]!.name : clean, connected: true, uid };
      return i;
    }
    if (this.snap.players.length >= 2) return null;
    this.snap.players.push({ pid, name: clean, connected: true, ready: false, ...(uid ? { uid } : {}) });
    return this.snap.players.length - 1;
  }

  disconnect(pid: string) {
    const i = this.indexOf(pid);
    if (i >= 0) {
      this.snap.players[i]!.connected = false;
      this.snap.videoActive = false;
    }
  }

  /** Accende o spegne il video per un giocatore; true se entrambi ora lo vogliono (serve il controllo del server). */
  setVideo(pid: string, on: boolean): boolean {
    const i = this.indexOf(pid);
    if (i < 0 || this.snap.random) return false;
    this.snap.players[i]!.wantsVideo = on;
    if (!on) this.snap.videoActive = false;
    this.snap.videoDenied = null;
    return this.snap.players.length === 2 && this.snap.players.every((p) => p.wantsVideo && p.connected);
  }

  /** Il giocatore è pronto: quando lo sono entrambi parte la partita (o la rivincita). */
  ready(pid: string, now: number) {
    const i = this.indexOf(pid);
    if (i < 0) return;
    const m = this.snap.match;
    if (m && m.phase !== 'over') return;
    this.snap.players[i]!.ready = true;
    if (this.snap.players.length === 2 && this.snap.players.every((p) => p.ready)) this.begin(now);
  }

  private begin(now: number) {
    const seed = Math.floor(this.random() * 2 ** 31);
    this.snap.deckSeed = seed;
    const first = this.snap.games === 0 ? (this.random() < 0.5 ? 0 : 1) : 1 - (this.snap.match?.active ?? 0);
    const match = createMatch({ players: this.snap.players.map((p) => ({ id: p.pid, name: p.name })), seed, first });
    this.snap.match = startMatch(match, now);
    this.snap.games++;
    this.snap.players.forEach((p) => (p.ready = false));
  }

  submit(pid: string, text: string, now: number): SubmitResult {
    const m = this.snap.match;
    if (!m) return 'ignored';
    const r = submit(m, this.deck, String(text).slice(0, 40), now, this.indexOf(pid));
    this.snap.match = r.state;
    return r.result;
  }

  quit(pid: string) {
    const i = this.indexOf(pid);
    if (this.snap.match && i >= 0) this.snap.match = forfeit(this.snap.match, i);
  }

  /** Avanza il tempo; true se lo stato è cambiato. */
  tick(now: number): boolean {
    const m = this.snap.match;
    if (!m) return false;
    const next = tick(m, this.deck, now);
    this.snap.match = next;
    return next !== m;
  }

  /** Quando il server deve risvegliarsi per far avanzare la partita. */
  nextAlarm(): number | null {
    return this.snap.match ? nextDeadline(this.snap.match) : null;
  }
}

/** Codice stanza leggibile (senza caratteri ambigui). */
export function roomCode(random: () => number = Math.random, length = 5): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length }, () => alphabet[Math.floor(random() * alphabet.length)]).join('');
}
