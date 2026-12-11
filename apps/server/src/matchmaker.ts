/**
 * Live random opponent ("Avversario casuale, in diretta").
 *
 * One Durable Object for everyone. A player opens a WebSocket while searching; the object pairs
 * players of similar level (window widening with time), proposes the match to both, and gives them
 * ACCEPT_MS to accept. When both accept it creates a DuelRoom (no video) and sends them its code.
 * Live games don't change the level. All state lives in the WebSocket attachments, so the object
 * can hibernate between messages.
 */
import { DurableObject } from 'cloudflare:workers';
import {
  ACCEPT_MS, curveForRating, pairQueue, roomCode, type MatchClientMsg, type MatchServerMsg, type QueueEntry,
} from '@lexfaceoff/game-core';
import type { Env } from './env';

const PAIR_EVERY_MS = 1_000;

interface Seeker {
  uid: string;
  name: string;
  rating: number;
  avoid: string[];
  since: number;
  /** Set while a match is being proposed. */
  offer?: { id: string; opponent: string; deadline: number; accepted: boolean };
}

export class Matchmaker extends DurableObject<Env> {
  async fetch(req: Request): Promise<Response> {
    if (req.headers.get('Upgrade') !== 'websocket') return new Response('websocket expected', { status: 426 });
    const uid = req.headers.get('X-User-Id');
    if (!uid) return new Response('unauthorized', { status: 401 });
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    // One search per account: a new one replaces the old (e.g. second tab).
    for (const ws of this.ctx.getWebSockets()) {
      if (ws !== server && this.seeker(ws)?.uid === uid) this.drop(ws, 4000, 'replaced');
    }
    const now = Date.now();
    const seeker: Seeker = {
      uid,
      name: decodeURIComponent(req.headers.get('X-User-Name') ?? '').slice(0, 20),
      rating: Number(req.headers.get('X-User-Rating')) || 1200,
      avoid: JSON.parse(req.headers.get('X-User-Avoid') ?? '[]') as string[],
      since: now,
    };
    server.serializeAttachment(seeker);
    this.send(server, { t: 'searching', since: now, serverNow: now });
    await this.schedule();
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    if (typeof data !== 'string') return;
    let msg: MatchClientMsg;
    try {
      msg = JSON.parse(data);
    } catch {
      return this.send(ws, { t: 'error', code: 'bad-request' });
    }
    if (msg.t === 'ping') return this.send(ws, { t: 'pong', c: msg.c, s: Date.now() });
    const me = this.seeker(ws);
    if (!me?.offer) return;
    const other = this.byUid(me.offer.opponent);
    if (msg.t === 'decline') {
      this.drop(ws, 1000, 'declined');
      if (other) this.requeue(other);
    } else if (msg.t === 'accept') {
      me.offer.accepted = true;
      ws.serializeAttachment(me);
      const o = other && this.seeker(other);
      if (!other || !o?.offer || o.offer.id !== me.offer.id) {
        // The opponent left: back in the queue.
        this.requeue(ws);
      } else if (o.offer.accepted) {
        await this.start(ws, me, other, o);
      } else {
        this.send(other, { t: 'opponent-accepted' });
      }
    }
    await this.schedule();
  }

  async webSocketClose(ws: WebSocket) {
    const me = this.seeker(ws);
    if (me?.offer) {
      const other = this.byUid(me.offer.opponent);
      if (other) this.requeue(other);
    }
    await this.schedule();
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws);
  }

  async alarm() {
    const now = Date.now();
    // Expired offers: who didn't accept leaves the search, who accepted goes back in the queue.
    for (const ws of this.ctx.getWebSockets()) {
      const s = this.seeker(ws);
      if (s?.offer && s.offer.deadline <= now) {
        if (s.offer.accepted) this.requeue(ws);
        else {
          this.send(ws, { t: 'expired' });
          this.drop(ws, 4008, 'timeout');
        }
      }
    }
    // New pairs among those waiting.
    const waiting = new Map<string, WebSocket>();
    const entries: QueueEntry[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const s = this.seeker(ws);
      if (!s || s.offer || waiting.has(s.uid)) continue;
      waiting.set(s.uid, ws);
      entries.push({ uid: s.uid, rating: s.rating, since: s.since, avoid: s.avoid });
    }
    for (const [a, b] of pairQueue(entries, now)) {
      const id = crypto.randomUUID();
      const deadline = now + ACCEPT_MS;
      const wa = waiting.get(a.uid)!;
      const wb = waiting.get(b.uid)!;
      const sa = this.seeker(wa)!;
      const sb = this.seeker(wb)!;
      sa.offer = { id, opponent: sb.uid, deadline, accepted: false };
      sb.offer = { id, opponent: sa.uid, deadline, accepted: false };
      wa.serializeAttachment(sa);
      wb.serializeAttachment(sb);
      this.send(wa, { t: 'found', opponent: { name: sb.name, rating: sb.rating }, deadline, serverNow: now });
      this.send(wb, { t: 'found', opponent: { name: sa.name, rating: sa.rating }, deadline, serverNow: now });
    }
    await this.schedule();
  }

  private async start(wa: WebSocket, a: Seeker, wb: WebSocket, b: Seeker) {
    const curve = curveForRating(Math.round((a.rating + b.rating) / 2));
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = roomCode();
      const stub = this.env.DUEL_ROOM.get(this.env.DUEL_ROOM.idFromName(code));
      const res = await stub.fetch('https://room/init', { method: 'POST', body: JSON.stringify({ code, curve, random: true }) });
      if (!res.ok) continue;
      for (const ws of [wa, wb]) {
        this.send(ws, { t: 'start', code });
        this.drop(ws, 1000, 'matched');
      }
      return;
    }
    for (const ws of [wa, wb]) this.send(ws, { t: 'error', code: 'busy' });
    this.requeue(wa);
    this.requeue(wb);
  }

  private requeue(ws: WebSocket) {
    const s = this.seeker(ws);
    if (!s) return;
    delete s.offer;
    ws.serializeAttachment(s);
    this.send(ws, { t: 'requeued' });
  }

  /** Wakes up every second while someone is waiting or deciding. */
  private async schedule() {
    const active = this.ctx.getWebSockets().some((ws) => this.seeker(ws));
    if (!active) return this.ctx.storage.deleteAlarm();
    const current = await this.ctx.storage.getAlarm();
    if (current === null) await this.ctx.storage.setAlarm(Date.now() + PAIR_EVERY_MS);
  }

  private seeker(ws: WebSocket): Seeker | null {
    return (ws.deserializeAttachment() as Seeker | null) ?? null;
  }

  private byUid(uid: string): WebSocket | undefined {
    return this.ctx.getWebSockets().find((ws) => this.seeker(ws)?.uid === uid);
  }

  /** Closes a socket and forgets the seeker, even before the close handshake ends. */
  private drop(ws: WebSocket, code: number, reason: string) {
    ws.serializeAttachment(null);
    try {
      ws.close(code, reason);
    } catch {
      /* already closed */
    }
  }

  private send(ws: WebSocket, msg: MatchServerMsg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      /* already closed */
    }
  }
}
