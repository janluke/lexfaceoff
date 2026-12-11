import { DurableObject } from 'cloudflare:workers';
import { Room, type ClientMsg, type RoomSnapshot, type ServerMsg } from '@lexfaceoff/game-core';
import { getQuizzes } from '@lexfaceoff/quiz-data';
import { Pool } from 'pg';
import type { Env } from './env';
import { videoAllowed } from './safety';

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
      const { code, curve, random } = await req.json<{ code: string; curve: RoomSnapshot['curve']; random?: boolean }>();
      if (this.room) return new Response('exists', { status: 409 });
      this.room = Room.create(getQuizzes('it'), code, curve, undefined, { random: !!random });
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
    const now = Date.now();
    if (msg.t === 'ping') return this.send(ws, { t: 'pong', c: msg.c, s: now });

    if (msg.t === 'hello') {
      const pid = String(msg.pid).slice(0, 64);
      const prevAtt = ws.deserializeAttachment() as Attachment | null;
      if (room.join(pid, prevAtt?.name ?? String(msg.name ?? ''), prevAtt?.userId) === null) {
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
    } else if (msg.t === 'rtc') {
      // WebRTC signaling: forwarded to the other player only if video was allowed.
      const me = ws.deserializeAttachment() as Attachment | null;
      if (!me?.pid || !room.snap.videoActive) return;
      for (const other of this.ctx.getWebSockets()) {
        const a = other.deserializeAttachment() as Attachment | null;
        if (other !== ws && a?.pid && a.pid !== me.pid) this.send(other, { t: 'rtc', data: msg.data });
      }
      return;
    } else if (msg.t === 'video') {
      const me = ws.deserializeAttachment() as Attachment | null;
      if (!me?.pid) return;
      if (room.setVideo(me.pid, !!msg.on)) {
        const ids = room.snap.players.map((p) => this.userIdOf(p.pid));
        const verdict = ids.every(Boolean) ? await this.checkVideo(ids[0]!, ids[1]!) : { ok: false as const, reason: 'error' };
        room.snap.videoActive = verdict.ok;
        room.snap.videoDenied = verdict.ok ? null : verdict.reason;
      }
    } else {
      const pid = (ws.deserializeAttachment() as Attachment | null)?.pid;
      if (!pid) return this.send(ws, { t: 'error', code: 'bad-request' });
      room.tick(now);
      if (msg.t === 'ready') room.ready(pid, now);
      else if (msg.t === 'quit') room.quit(pid);
      else if (msg.t === 'submit') {
        const result = room.submit(pid, msg.text, now);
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
      await this.ctx.storage.deleteAll();
      this.room = null;
      return;
    }
    if (room.tick(now)) this.broadcast();
    await this.save(false);
  }

  private userIdOf(pid: string): string | undefined {
    for (const ws of this.ctx.getWebSockets()) {
      const a = ws.deserializeAttachment() as Attachment | null;
      if (a?.pid === pid && a.userId) return a.userId;
    }
    return undefined;
  }

  private async checkVideo(a: string, b: string) {
    const pool = new Pool({ connectionString: this.env.HYPERDRIVE.connectionString, max: 1 });
    try {
      return await videoAllowed(pool, a, b);
    } catch {
      return { ok: false as const, reason: 'error' };
    } finally {
      this.ctx.waitUntil(pool.end());
    }
  }

  private async save(touch = true) {
    if (!this.room) return;
    await this.ctx.storage.put('snap', this.room.snap);
    if (touch) await this.ctx.storage.put('touched', Date.now());
    const next = this.room.nextAlarm() ?? Date.now() + IDLE_TTL_MS;
    await this.ctx.storage.setAlarm(next);
  }

  private broadcast() {
    const room = this.room;
    if (!room) return;
    const now = Date.now();
    for (const ws of this.ctx.getWebSockets()) {
      const pid = (ws.deserializeAttachment() as Attachment | null)?.pid;
      if (!pid) continue;
      this.send(ws, { t: 'room', room: room.snap, you: room.indexOf(pid), serverNow: now });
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
