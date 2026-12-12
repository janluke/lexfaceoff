import { DurableObject } from 'cloudflare:workers';
import { Room, callActive, nextRevealDeadline, playerScore, type ClientMsg, type RoomSnapshot, type ServerMsg } from '@lexfaceoff/game-core';
import { getQuizzes } from '@lexfaceoff/quiz-data';
import { Pool } from 'pg';
import type { Env } from './env';
import { videoAllowed } from './safety';
import { hub } from './live';
import { recordLiveResult } from './tournaments';

/** A room stays alive at most this long after the last activity. */
const IDLE_TTL_MS = 2 * 60 * 60 * 1000;

interface Attachment { pid: string; userId?: string; name?: string }

/**
 * Durable Object di una stanza di duello. Tiene la partita (logica in game-core/room.ts),
 * riceve i messaggi dei due giocatori via WebSocket (API con ibernazione)
 * e usa gli allarmi per far avanzare il tempo (fine countdown, pausa, tempo scaduto).
 */
export class DuelRoom extends DurableObject<Env> {
  private room: Room | null = null;
  /** Istante dell'ultimo broadcast, per sapere quando è comparsa una nuova lettera da mandare. */
  private lastBroadcast = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      const snap = await ctx.storage.get<RoomSnapshot>('snap');
      if (snap) this.room = new Room(getQuizzes('it'), snap);
    });
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === '/init') {
      const { code, curve, tournament, random } = await req.json<{
        code: string; curve: RoomSnapshot['curve']; tournament?: RoomSnapshot['tournament']; random?: boolean;
      }>();
      if (this.room) return new Response('exists', { status: 409 });
      this.room = Room.create(getQuizzes('it'), code, curve, undefined, tournament ? { tournament } : random ? { random: true } : undefined);
      await this.save();
      return new Response('ok');
    }
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('websocket atteso', { status: 426 });
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    // Account verified by the Worker (the token is mandatory): its id is needed for the video checks,
    // its name is the one shown in the room (not a name chosen by the client).
    const userId = req.headers.get('X-User-Id') ?? undefined;
    const name = req.headers.get('X-User-Name') ? decodeURIComponent(req.headers.get('X-User-Name')!) : undefined;
    server.serializeAttachment({ pid: '', userId, name } satisfies Attachment);
    if (!this.room) {
      this.send(server, { t: 'error', code: 'not-found' });
      server.close(4004, 'not-found');
    }
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    const room = this.room;
    if (!room || typeof data !== 'string') return;
    let msg: ClientMsg;
    try {
      msg = JSON.parse(data);
    } catch {
      return this.send(ws, { t: 'error', code: 'bad-request' });
    }
    if (!msg || typeof msg !== 'object') return this.send(ws, { t: 'error', code: 'bad-request' });
    const now = Date.now();
    if (msg.t === 'ping') return this.send(ws, { t: 'pong', c: msg.c, s: now });

    if (msg.t === 'hello') {
      const pid = String(msg.pid).slice(0, 64);
      const prevAtt = ws.deserializeAttachment() as Attachment | null;
      if (room.join(pid, prevAtt?.name ?? String(msg.name ?? ''), prevAtt?.userId, msg.mic === true) === null) {
        this.send(ws, { t: 'error', code: 'full' });
        ws.close(4009, 'full');
        return;
      }
      // One connection per player: close the old ones.
      for (const other of this.ctx.getWebSockets()) {
        if (other !== ws && (other.deserializeAttachment() as Attachment | null)?.pid === pid) other.close(4000, 'replaced');
      }
      const prev = ws.deserializeAttachment() as Attachment | null;
      ws.serializeAttachment({ pid, userId: prev?.userId, name: prev?.name } satisfies Attachment);
      if (room.needsAvCheck()) await this.checkAv(room);
    } else if (msg.t === 'rtc') {
      // WebRTC signalling: relayed to the other player only while the call is up.
      const me = ws.deserializeAttachment() as Attachment | null;
      if (!me?.pid || !callActive(room.snap)) return;
      for (const other of this.ctx.getWebSockets()) {
        const a = other.deserializeAttachment() as Attachment | null;
        if (other !== ws && a?.pid && a.pid !== me.pid) this.send(other, { t: 'rtc', data: msg.data });
      }
      return;
    } else if (msg.t === 'media') {
      const me = ws.deserializeAttachment() as Attachment | null;
      if (!me?.pid) return;
      // Turning a camera on re-checks the verdict, so a block made meanwhile takes effect.
      if (msg.camera === true && room.snap.players.length === 2) await this.checkAv(room);
      if (!room.setMedia(me.pid, { camera: msg.camera, mic: msg.mic })) return;
    } else {
      const pid = (ws.deserializeAttachment() as Attachment | null)?.pid;
      if (!pid) return this.send(ws, { t: 'error', code: 'bad-request' });
      room.tick(now);
      if (msg.t === 'ready') room.ready(pid, now);
      else if (msg.t === 'quit') room.quit(pid);
      else if (msg.t === 'resume') room.resume(pid, now);
      else if (msg.t === 'submit') {
        const result = room.submit(pid, msg.text, now, msg.voice);
        this.send(ws, { t: 'answer', result, serverNow: now });
        if (result === 'wrong' || result === 'ignored') return void (await this.save()); // nothing visible to the others changed
      }
    }
    await this.save();
    this.broadcast();
  }

  async webSocketClose(ws: WebSocket) {
    const pid = (ws.deserializeAttachment() as Attachment | null)?.pid;
    if (!pid || !this.room) return;
    const stillThere = this.ctx.getWebSockets().some((o) => o !== ws && (o.deserializeAttachment() as Attachment | null)?.pid === pid);
    if (!stillThere) {
      this.room.disconnect(pid);
      await this.save();
      this.broadcast();
    }
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws);
  }

  async alarm() {
    const room = this.room;
    if (!room) return;
    const now = Date.now();
    const lastActive = (await this.ctx.storage.get<number>('touched')) ?? now;
    if (now - lastActive > IDLE_TTL_MS && !this.ctx.getWebSockets().length) {
      if (await this.ctx.storage.get<boolean>('playing')) {
        for (const p of room.snap.players) if (p.uid) await hub(this.env, p.uid).setPlaying(false).catch(() => {});
      }
      await this.ctx.storage.deleteAll();
      this.room = null;
      return;
    }
    // Un cambio di fase (countdown finito, tempo scaduto) o la comparsa di una nuova lettera: in
    // entrambi i casi si ribroadcasta, perché online le lettere le spinge il server con la vista oscurata.
    const changed = room.tick(now);
    if (changed || this.letterDue(now)) this.broadcast();
    await this.save(false);
  }

  /** Vero se tra l'ultimo broadcast e ora è comparsa una nuova lettera da mandare. */
  private letterDue(now: number): boolean {
    const m = this.room?.snap.match;
    if (!m || m.phase !== 'playing' || !m.word) return false;
    const reveal = nextRevealDeadline(m, this.lastBroadcast);
    return reveal !== null && now >= reveal;
  }

  /** Asks the database whether the two players may see and hear each other (adult friends, no block). */
  private async checkAv(room: Room) {
    if (room.snap.random) return room.setAvVerdict(false, 'random');
    const [a, b] = room.snap.players.map((p) => p.uid);
    if (!a || !b) return room.setAvVerdict(false, 'guest');
    const pool = new Pool({ connectionString: this.env.HYPERDRIVE.connectionString, max: 1 });
    try {
      const verdict = await videoAllowed(pool, a, b);
      room.setAvVerdict(verdict.ok, verdict.ok ? null : verdict.reason);
    } catch {
      // Database unreachable: no audio/video, but leave the verdict open so a later attempt can retry.
      room.setAvVerdict(false, 'error');
      room.snap.avAllowed = undefined;
    } finally {
      this.ctx.waitUntil(pool.end());
    }
  }

  /** Tells the players' hubs whether they are in a live match (friends see "in partita"). */
  private async syncPlaying() {
    const room = this.room;
    if (!room) return;
    const m = room.snap.match;
    const playing = !!m && m.phase !== 'over';
    if (((await this.ctx.storage.get<boolean>('playing')) ?? false) === playing) return;
    await this.ctx.storage.put('playing', playing);
    for (const p of room.snap.players) {
      if (p.uid) this.ctx.waitUntil(hub(this.env, p.uid).setPlaying(playing).catch(() => {}));
    }
  }

  /**
   * Tournament room: once the duel is over, its result goes into the tournament (retried until it is stored).
   * A draw (nobody solved anything) has no winner: the tournament decides it from the two scores.
   */
  private async reportTournament() {
    const room = this.room;
    const tour = room?.snap.tournament;
    const m = room?.snap.match;
    if (!room || !tour || !m || m.phase !== 'over') return;
    if (await this.ctx.storage.get<boolean>('reported')) return;
    const players = room.snap.players.map((p, i) => {
      const score = playerScore(m.players[i]!);
      return {
        uid: p.uid ?? '', solved: score.solved, tiebreakMs: score.tiebreakMs,
        words: m.players[i]!.results.map((r) => ({ q: r.quizId, outcome: r.outcome, ms: Math.round(r.ms) })),
      };
    });
    const winner = m.winner === null ? null : room.snap.players[m.winner]?.uid;
    if (winner === undefined) return;
    const pool = new Pool({ connectionString: this.env.HYPERDRIVE.connectionString, max: 1 });
    try {
      if (await recordLiveResult(pool, { tournamentId: tour.id, matchId: tour.matchId, code: room.snap.code, winner, players })) {
        await this.ctx.storage.put('reported', true);
      }
    } catch (e) {
      console.error('tournament result', e);
    } finally {
      this.ctx.waitUntil(pool.end());
    }
  }

  private async save(touch = true) {
    if (!this.room) return;
    await this.syncPlaying();
    await this.reportTournament();
    await this.ctx.storage.put('snap', this.room.snap);
    if (touch) await this.ctx.storage.put('touched', Date.now());
    const next = this.room.nextAlarm(Date.now()) ?? Date.now() + IDLE_TTL_MS;
    await this.ctx.storage.setAlarm(next);
  }

  private broadcast() {
    const room = this.room;
    if (!room) return;
    const now = Date.now();
    this.lastBroadcast = now;
    // Vista oscurata: i client non ricevono mai parola e ordine delle lettere.
    const view = room.view(now);
    for (const ws of this.ctx.getWebSockets()) {
      const pid = (ws.deserializeAttachment() as Attachment | null)?.pid;
      if (!pid) continue;
      this.send(ws, { t: 'room', room: view, you: room.indexOf(pid), serverNow: now });
    }
  }

  private send(ws: WebSocket, msg: ServerMsg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* connessione già chiusa */
    }
  }
}
