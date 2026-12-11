import { DurableObject } from 'cloudflare:workers';
import { Pool } from 'pg';
import {
  LIVE_PING, LIVE_PONG, type FriendPresence, type LiveClientMsg, type LiveEvent, type PresenceStatus,
} from '@lexfaceoff/game-core';
import type { Env } from './env';

/** After the last socket closes, wait this long before telling friends (a page reload must not blink). */
const OFFLINE_GRACE_MS = 10_000;

/**
 * One Durable Object per user (idFromName(userId)): holds the app's live WebSockets,
 * tells friends when the user goes online, starts or ends a live duel, or goes offline,
 * and pushes events (invites, friend changes) to the user.
 * Online = at least one open socket; "playing" is set by the duel room; hidden status shows as offline.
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
    this.ctx.waitUntil(this.withDb(async (db) => {
      const { rows } = await db.query('SELECT hide_presence FROM profile WHERE user_id = $1', [uid]);
      await this.ctx.storage.put('hidden', !!rows[0]?.hide_presence);
      // Listed among the players you can challenge (unless the status is hidden, see players.ts).
      await db.query('INSERT INTO online_player (user_id) VALUES ($1) ON CONFLICT (user_id) DO NOTHING', [uid]);
      await this.announce(db);
      await this.sendSnapshot(server, db);
    }));
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    if (typeof data !== 'string') return;
    let msg: LiveClientMsg;
    try {
      msg = JSON.parse(data);
    } catch {
      return;
    }
    if (msg.t === 'sync') await this.withDb((db) => this.sendSnapshot(ws, db));
  }

  async webSocketClose(ws: WebSocket) {
    if (!this.ctx.getWebSockets().some((o) => o !== ws)) await this.ctx.storage.setAlarm(Date.now() + OFFLINE_GRACE_MS);
  }

  async webSocketError(ws: WebSocket) {
    await this.webSocketClose(ws);
  }

  async alarm() {
    if (this.ctx.getWebSockets().length) return;
    await this.withDb(async (db) => {
      const uid = await this.uid();
      await db.query('UPDATE profile SET last_seen = now() WHERE user_id = $1', [uid]);
      await db.query('DELETE FROM online_player WHERE user_id = $1', [uid]);
      await this.announce(db);
    });
  }

  // ---- RPC from the Worker, the duel rooms and other hubs ----

  /** Status as friends see it. */
  async status(): Promise<PresenceStatus> {
    if (!this.ctx.getWebSockets().length || (await this.ctx.storage.get<boolean>('hidden'))) return 'offline';
    return (await this.ctx.storage.get<boolean>('playing')) ? 'playing' : 'online';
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

  /** Hides or shows the status; friends are told right away. */
  async setHidden(hidden: boolean): Promise<void> {
    await this.ctx.storage.put('hidden', hidden);
    await this.withDb((db) => this.announce(db));
  }

  /** Set by a duel room when a live match starts or ends. */
  async setPlaying(playing: boolean): Promise<void> {
    await this.ctx.storage.put('playing', playing);
    await this.withDb((db) => this.announce(db));
  }

  // ---- internals ----

  /** Tells friends the current status, only if it differs from what they were last told. */
  private async announce(db: Pool) {
    const status = await this.status();
    if (((await this.ctx.storage.get<PresenceStatus>('announced')) ?? 'offline') === status) return;
    await this.ctx.storage.put('announced', status);
    const uid = await this.uid();
    const presence: FriendPresence = { status, lastSeen: status === 'offline' && !(await this.ctx.storage.get('hidden')) ? new Date().toISOString() : null };
    const friends = await friendRows(db, uid);
    await Promise.allSettled(friends.map((f) => hub(this.env, f.id).push({ t: 'presence', id: uid, presence })));
  }

  private async sendSnapshot(ws: WebSocket, db: Pool) {
    const friends = await friendRows(db, await this.uid());
    const statuses = await Promise.all(friends.map((f) => hub(this.env, f.id).status().catch(() => 'offline' as const)));
    const event: LiveEvent = {
      t: 'presence-all',
      friends: Object.fromEntries(friends.map((f, i) => [f.id, presenceOf(statuses[i]!, f)])),
    };
    try {
      ws.send(JSON.stringify(event));
    } catch {
      /* already closed */
    }
  }

  private async uid(): Promise<string> {
    return (await this.ctx.storage.get<string>('uid')) ?? '';
  }

  private async withDb(fn: (db: Pool) => Promise<void>) {
    const db = new Pool({ connectionString: this.env.HYPERDRIVE.connectionString, max: 1 });
    try {
      await fn(db);
    } catch (e) {
      console.error('user hub', e);
    } finally {
      this.ctx.waitUntil(db.end());
    }
  }
}

interface FriendRow { id: string; last_seen: Date | null; hide_presence: boolean | null }

async function friendRows(db: Pool, uid: string): Promise<FriendRow[]> {
  const { rows } = await db.query(
    `SELECT f.id, p.last_seen, p.hide_presence FROM (
       SELECT CASE WHEN user_a = $1 THEN user_b ELSE user_a END AS id
       FROM friendship WHERE (user_a = $1 OR user_b = $1) AND status = 'accepted') f
     LEFT JOIN profile p ON p.user_id = f.id`, [uid]);
  return rows as FriendRow[];
}

function presenceOf(status: PresenceStatus, row: FriendRow): FriendPresence {
  const lastSeen = status === 'offline' && !row.hide_presence && row.last_seen ? new Date(row.last_seen).toISOString() : null;
  return { status, lastSeen };
}

export function hub(env: Env, uid: string) {
  return env.USER_HUB.get(env.USER_HUB.idFromName(uid));
}

/** Pushes an event to a user's open apps; never fails the caller (the app also resyncs on reconnect). */
export async function pushTo(env: Env, uid: string, event: LiveEvent): Promise<void> {
  try {
    await hub(env, uid).push(event);
  } catch (e) {
    console.error('live push', e);
  }
}

/** Presence of the given friends (for the friends overview). */
export async function presenceMap(env: Env, db: Pool, uid: string): Promise<Record<string, FriendPresence>> {
  const friends = await friendRows(db, uid);
  const statuses = await Promise.all(friends.map((f) => hub(env, f.id).status().catch(() => 'offline' as const)));
  return Object.fromEntries(friends.map((f, i) => [f.id, presenceOf(statuses[i]!, f)]));
}
