import { DurableObject } from 'cloudflare:workers';
import { Pool } from 'pg';
import { LIVE_PING, LIVE_PONG, type LiveClientMsg, type LiveEvent } from '@lexfaceoff/game-core';
import type { Env } from './env';

/** After the last socket closes, wait this long before telling friends (a page reload must not blink). */
const OFFLINE_GRACE_MS = 10_000;

/**
 * One Durable Object per user (idFromName(userId)): holds the app's live WebSockets,
 * tells friends when the user goes online or offline and pushes events (invites, friend changes) to the user.
 * Presence is in memory/storage only: online = at least one open socket and status not hidden.
 */
export class UserHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Keep-alives are answered by the runtime without waking the object.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(LIVE_PING, LIVE_PONG));
  }

  /** WebSocket from the Worker, which has already authenticated the user (X-User-Id). */
  async fetch(req: Request): Promise<Response> {
    const uid = req.headers.get('X-User-Id');
    if (!uid || req.headers.get('Upgrade') !== 'websocket') return new Response('websocket expected', { status: 426 });
    await this.ctx.storage.put('uid', uid);
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    await this.ctx.storage.deleteAlarm();
    this.ctx.waitUntil(this.connected(server));
    return new Response(null, { status: 101, webSocket: client });
  }

  private async connected(ws: WebSocket) {
    const db = this.db();
    try {
      const { rows } = await db.query('SELECT hide_presence FROM profile WHERE user_id = $1', [await this.uid()]);
      await this.ctx.storage.put('hidden', !!rows[0]?.hide_presence);
      await this.announce(db);
      await this.sendSnapshot(ws, db);
    } catch (e) {
      console.error('live connect', e);
    } finally {
      this.ctx.waitUntil(db.end());
    }
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    if (typeof data !== 'string') return;
    let msg: LiveClientMsg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    if (msg.t === 'sync') {
      const db = this.db();
      try {
        await this.sendSnapshot(ws, db);
      } finally {
        this.ctx.waitUntil(db.end());
      }
    }
  }

  async webSocketClose(ws: WebSocket) {
    if (!this.ctx.getWebSockets().some((o) => o !== ws)) await this.ctx.storage.setAlarm(Date.now() + OFFLINE_GRACE_MS);
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws);
  }

  async alarm() {
    if (this.ctx.getWebSockets().length) return;
    const db = this.db();
    try {
      await this.announce(db);
    } finally {
      this.ctx.waitUntil(db.end());
    }
  }

  // ---- RPC from the Worker and from other hubs ----

  /** Online as friends see it: an open app and the status not hidden. */
  async isOnline(): Promise<boolean> {
    return this.ctx.getWebSockets().length > 0 && !(await this.ctx.storage.get<boolean>('hidden'));
  }

  /** Sends an event to every open app of this user. */
  async push(event: LiveEvent): Promise<void> {
    const data = JSON.stringify(event);
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(data);
      } catch {
        /* already closed */
      }
    }
  }

  /** Hides or shows the online status; friends are told right away. */
  async setHidden(hidden: boolean): Promise<void> {
    await this.ctx.storage.put('hidden', hidden);
    const db = this.db();
    try {
      await this.announce(db);
    } finally {
      this.ctx.waitUntil(db.end());
    }
  }

  // ---- internals ----

  /** Tells friends the current presence, only if it differs from what they were last told. */
  private async announce(db: Pool) {
    const online = await this.isOnline();
    if (((await this.ctx.storage.get<boolean>('announced')) ?? false) === online) return;
    await this.ctx.storage.put('announced', online);
    const uid = await this.uid();
    const friends = await friendIds(db, uid);
    await Promise.allSettled(friends.map((id) => hub(this.env, id).push({ t: 'presence', id: uid, online })));
  }

  private async sendSnapshot(ws: WebSocket, db: Pool) {
    const friends = await friendIds(db, await this.uid());
    const states = await Promise.all(friends.map((id) => hub(this.env, id).isOnline().catch(() => false)));
    const event: LiveEvent = { t: 'presence-all', online: Object.fromEntries(friends.map((id, i) => [id, states[i]!])) };
    try {
      ws.send(JSON.stringify(event));
    } catch {
      /* already closed */
    }
  }

  private async uid(): Promise<string> {
    return (await this.ctx.storage.get<string>('uid')) ?? '';
  }

  private db() {
    return new Pool({ connectionString: this.env.HYPERDRIVE.connectionString, max: 1 });
  }
}

async function friendIds(db: Pool, uid: string): Promise<string[]> {
  const { rows } = await db.query(
    `SELECT CASE WHEN user_a = $1 THEN user_b ELSE user_a END AS id
     FROM friendship WHERE (user_a = $1 OR user_b = $1) AND status = 'accepted'`, [uid]);
  return rows.map((r) => r.id as string);
}

export function hub(env: Env, uid: string) {
  return env.USER_HUB.get(env.USER_HUB.idFromName(uid));
}

/** Pushes an event to a user's open apps; never fails the caller (the app also refetches on reconnect). */
export async function pushTo(env: Env, uid: string, event: LiveEvent): Promise<void> {
  try {
    await hub(env, uid).push(event);
  } catch (e) {
    console.error('live push', e);
  }
}

/** Whether each friend is online (for the friends overview). */
export async function onlineMap(env: Env, ids: string[]): Promise<Record<string, boolean>> {
  const states = await Promise.all(ids.map((id) => hub(env, id).isOnline().catch(() => false)));
  return Object.fromEntries(ids.map((id, i) => [id, states[i]!]));
}
