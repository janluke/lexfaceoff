/**
 * Stanza di duello online tra due giocatori: logica pura, senza rete.
 * Il server (Durable Object) la usa come unica fonte di verità; i test la usano direttamente.
 */
import { buildDeck, type Curve } from './deck';
import {
  cleanCandidates, createMatch, forfeit, nextDeadline, nextRevealDeadline, redactMatch, resume, startMatch, submit, tick,
  type Deck, type GameQuiz, type MatchState, type RedactedMatch, type SubmitResult,
} from './match-state';

export interface RoomPlayer {
  pid: string;
  name: string;
  connected: boolean;
  ready: boolean;
  /** Camera on (off by default). Each player decides for themselves. */
  camera?: boolean;
  /** Microphone on: voice answers and, when a call is up, audio to the other player. */
  mic?: boolean;
  /** Camera was on when the current match started: only then it can be toggled during the match. */
  cameraInMatch?: boolean;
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
  /**
   * Whether audio/video between the two players is allowed (adult friends, no block), as checked by the server.
   * Undefined until both players are in the room.
   */
  avAllowed?: boolean;
  /** Why the server does not allow audio/video, if it denied it. */
  avDenied?: string | null;
  /** Room created by the live random matchmaking: players are strangers, so there is no video. */
  random?: boolean;
  /**
   * Live match of an online tournament: only its two players may join, it is played once
   * (no rematch) and the server records the result in the tournament.
   */
  tournament?: { id: string; matchId: string; uids: string[] };
}

/**
 * Istantanea mandata ai client online: come RoomSnapshot ma con la partita oscurata (vedi redactMatch).
 * Il server tiene RoomSnapshot con lo stato completo; i client non ricevono mai parola e ordine.
 */
export type RedactedSnapshot = Omit<RoomSnapshot, 'match' | 'deckSeed'> & { match: RedactedMatch | null };

/** Who can see and hear whom: the call is up when it is allowed, both are connected and at least one camera is on. */
export function callActive(snap: RoomSnapshot | RedactedSnapshot): boolean {
  return !!snap.avAllowed && snap.players.length === 2
    && snap.players.every((p) => p.connected) && snap.players.some((p) => p.camera);
}

/** Messaggi dal client al server. */
export type ClientMsg =
  | { t: 'hello'; pid: string; name: string; mic?: boolean }
  | { t: 'ready' }
  | { t: 'submit'; text: string | string[]; voice?: boolean }
  | { t: 'quit' }
  /** Duel stopped before the extra word: the player who gets it continues. */
  | { t: 'resume' }
  | { t: 'ping'; c: number }
  /** Turns the own camera and/or microphone on or off. */
  | { t: 'media'; camera?: boolean; mic?: boolean }
  /** Messaggi WebRTC (offerta, risposta, candidati) da girare all'altro giocatore. */
  | { t: 'rtc'; data: unknown };

/** Messaggi dal server al client. */
export type ServerMsg =
  | { t: 'room'; room: RedactedSnapshot; you: number; serverNow: number }
  | { t: 'answer'; result: SubmitResult; serverNow: number }
  | { t: 'pong'; c: number; s: number }
  | { t: 'rtc'; data: unknown }
  | { t: 'error'; code: 'full' | 'bad-request' | 'not-found' };

export const MAX_NAME = 20;

export class Room {
  private deckCache: { seed: number; deck: Deck } | null = null;

  constructor(private pool: readonly GameQuiz[], public snap: RoomSnapshot, private random: () => number = Math.random) {}

  static create(pool: readonly GameQuiz[], code: string, curve: Curve = 'progressiva', random?: () => number,
    extra?: Pick<RoomSnapshot, 'tournament' | 'random'>): Room {
    return new Room(pool, { code, curve, players: [], match: null, deckSeed: 0, games: 0, ...extra }, random);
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
  join(pid: string, name: string, uid?: string, mic?: boolean): number | null {
    const clean = name.trim().slice(0, MAX_NAME) || 'Giocatore';
    // A tournament room is reserved to the two players of that match.
    if (this.snap.tournament && (!uid || !this.snap.tournament.uids.includes(uid))) return null;
    const i = this.indexOf(pid);
    if (i >= 0) {
      const p = this.snap.players[i]!;
      // The seat belongs to the account that took it: the device id is sent by the client and the
      // opponent sees it, so alone it must not be enough to take over a seat (and quit for its player).
      if (p.uid && p.uid !== uid) return null;
      if (p.uid !== uid) this.snap.avAllowed = undefined;
      this.snap.players[i] = { ...p, name: this.snap.match ? p.name : clean, connected: true, uid };
      return i;
    }
    if (this.snap.players.length >= 2) return null;
    // A tournament match is between two accounts: one of them can't take both seats and play itself.
    if (this.snap.tournament && this.snap.players.some((p) => p.uid === uid)) return null;
    this.snap.players.push({ pid, name: clean, connected: true, ready: false, camera: false, mic: !!mic, ...(uid ? { uid } : {}) });
    return this.snap.players.length - 1;
  }

  disconnect(pid: string) {
    const i = this.indexOf(pid);
    if (i >= 0) this.snap.players[i]!.connected = false;
  }

  /**
   * Changes the own camera/microphone. The camera is decided in the waiting room: during a match it can only be
   * paused and resumed by who started the match with it on. Returns true if something changed.
   */
  setMedia(pid: string, media: { camera?: boolean; mic?: boolean }): boolean {
    const p = this.snap.players[this.indexOf(pid)];
    if (!p) return false;
    let changed = false;
    if (typeof media.mic === 'boolean' && media.mic !== !!p.mic) {
      p.mic = media.mic;
      changed = true;
    }
    if (typeof media.camera === 'boolean' && media.camera !== !!p.camera) {
      const playing = !!this.snap.match && this.snap.match.phase !== 'over';
      const canTurnOn = !this.snap.random && this.snap.avAllowed !== false && (!playing || !!p.cameraInMatch);
      if (!media.camera || canTurnOn) {
        p.camera = media.camera;
        changed = true;
      }
    }
    return changed;
  }

  /** Records the server's verdict on audio/video; when it is denied every camera goes off. */
  setAvVerdict(allowed: boolean, reason: string | null = null) {
    this.snap.avAllowed = allowed;
    this.snap.avDenied = allowed ? null : reason;
    if (!allowed) this.snap.players.forEach((p) => (p.camera = false));
  }

  /** True when the server should (re)check audio/video: both players are in and the verdict is unknown. */
  needsAvCheck(): boolean {
    return this.snap.avAllowed === undefined && this.snap.players.length === 2 && this.snap.players.every((p) => p.uid);
  }

  /** Il giocatore è pronto: quando lo sono entrambi parte la partita (o la rivincita). */
  ready(pid: string, now: number) {
    const i = this.indexOf(pid);
    if (i < 0) return;
    const m = this.snap.match;
    if (m && m.phase !== 'over') return;
    // A tournament match is played once: no rematch.
    if (this.snap.tournament && this.snap.games > 0) return;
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
    this.snap.players.forEach((p) => {
      p.ready = false;
      p.cameraInMatch = !!p.camera;
    });
  }

  submit(pid: string, text: unknown, now: number, voice: unknown = false): SubmitResult {
    const m = this.snap.match;
    if (!m) return 'ignored';
    // Il riconoscitore vocale può dare più candidati: li verifichiamo tutti in un solo giro.
    const candidates = cleanCandidates(text);
    const r = submit(m, this.deck, candidates, now, this.indexOf(pid), voice === true);
    this.snap.match = r.state;
    return r.result;
  }

  /** The player who gets the extra word continues after the stop that explains the rule. */
  resume(pid: string, now: number) {
    const m = this.snap.match;
    if (m) this.snap.match = resume(m, this.deck, now, this.indexOf(pid));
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

  /** Quando il server deve risvegliarsi: fine di una fase, tempo scaduto, o la prossima lettera da rivelare. */
  nextAlarm(now = Date.now()): number | null {
    const m = this.snap.match;
    if (!m) return null;
    const deadline = nextDeadline(m);
    const reveal = nextRevealDeadline(m, now);
    if (deadline === null) return reveal;
    if (reveal === null) return deadline;
    return Math.min(deadline, reveal);
  }

  /** Vista oscurata della stanza da mandare ai client (parola e ordine esclusi). */
  view(now: number): RedactedSnapshot {
    // The deck seed stays on the server: with the quiz archive it gives every word of the match.
    const { deckSeed: _deckSeed, match, ...pub } = this.snap;
    return { ...pub, match: match ? redactMatch(match, now) : null };
  }
}

/** Codice stanza leggibile (senza caratteri ambigui). */
export function roomCode(random: () => number = Math.random, length = 5): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from({ length }, () => alphabet[Math.floor(random() * alphabet.length)]).join('');
}
