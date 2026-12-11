import { betterAuth } from 'better-auth';
import { Pool } from 'pg';
import { roomCode, type Curve } from '@lexfaceoff/game-core';
import type { Env } from './env';
import { cors, json } from './http';
import { authOptions } from './auth-config';
import { createChallenge, getChallenge, myChallenges, submitEntry, type User } from './challenges';
import { guardAuthRequest, onlineStats, profileHooks, requireAccount, type SessionUser } from './account';
import { blockUser, listBlocked, myVideoStatus, reportUser, unblockUser } from './safety';
import { iceServers } from './turn';
import { ogFor, rewriteOg } from './og';
import { declineDuel, getDuel, getRating, myDuels, playDuel, startFriendDuel, startRandomDuel, submitDuelEntry } from './duels';
import { acceptFriend, addFriend, friendsOverview, markInviteSeen, removeFriend, sendInvites } from './friends';

export { DuelRoom } from './duel-room';
export { Matchmaker } from './matchmaker';

const CURVES: Curve[] = ['facile', 'progressiva', 'difficile'];

function makeAuth(env: Env, pool: Pool, req: Request) {
  const allowed = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim());
  const origin = req.headers.get('Origin');
  return betterAuth({ ...authOptions(pool, {
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.PUBLIC_URL,
    // "*" (development only) accepts the request origin.
    trustedOrigins: allowed.includes('*') ? (origin ? [origin] : []) : allowed,
    google: env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } : undefined,
  }), databaseHooks: profileHooks });
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const h = cors(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const path = url.pathname;

    // Also tells the app which sign-in methods exist (Google only when configured).
    if (path === '/api/health') return json({ ok: true, google: !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) }, {}, h);

    // Web app (when the Worker serves it: assets in wrangler.jsonc). The main page gets
    // the invite link preview; everything else is static files.
    if (!path.startsWith('/api/') && env.ASSETS) {
      const res = await env.ASSETS.fetch(req);
      const isPage = (res.headers.get('Content-Type') ?? '').includes('text/html');
      if (!isPage || req.method !== 'GET') return res;
      let pool: Pool | null = null;
      try {
        const og = await ogFor(url, () => (pool ??= new Pool({ connectionString: env.HYPERDRIVE.connectionString, max: 1 })));
        return rewriteOg(res, url, og);
      } finally {
        if (pool) ctx.waitUntil((pool as Pool).end());
      }
    }

    if (!path.startsWith('/api/')) return json({ error: 'not-found' }, { status: 404 }, h);

    // ---- Everything online needs an account (Postgres) ----
    const pool = new Pool({ connectionString: env.HYPERDRIVE.connectionString, max: 1 });
    try {
      const auth = makeAuth(env, pool, req);
      if (path.startsWith('/api/auth/')) {
        if (req.method === 'POST') {
          const body = await req.clone().json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
          const current = async () => ((await auth.api.getSession({ headers: req.headers }))?.user as SessionUser | undefined) ?? null;
          const bad = await guardAuthRequest(path, body, current);
          if (bad) return json({ error: bad.error }, { status: bad.status }, h);
        }
        const res = await auth.handler(req);
        const out = new Response(res.body, res);
        for (const [k, v] of Object.entries(h)) out.headers.set(k, v);
        out.headers.set('Access-Control-Expose-Headers', 'set-auth-token');
        return out;
      }
      // The room WebSocket: the browser cannot send headers there, so the token comes in the query.
      const room = path.match(/^\/api\/rooms\/([A-Z2-9]{4,8})\/ws$/);
      const matchmaking = path === '/api/matchmaking/ws';
      const token = room || matchmaking ? url.searchParams.get('token') : null;
      const check = await requireAccount(auth, token ? new Headers({ Authorization: `Bearer ${token}` }) : req.headers);
      if (!check.ok) return json({ error: check.error }, { status: check.status }, h);
      const user: User = check.user;
      const send = (r: { status: number; body: unknown }) => json(r.body, { status: r.status }, h);

      // ---- Live duels (Durable Objects) ----
      if (room) {
        const headers = new Headers(req.headers);
        headers.set('X-User-Id', user.id);
        headers.set('X-User-Name', encodeURIComponent(user.name));
        return env.DUEL_ROOM.get(env.DUEL_ROOM.idFromName(room[1]!)).fetch(new Request(req, { headers }));
      }
      // ---- Live random opponent: one matchmaker for everyone; level and blocks come from the database ----
      if (matchmaking) {
        if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'websocket' }, { status: 426 }, h);
        const rating = await getRating(pool, user.id);
        const blocks = await pool.query(
          'SELECT CASE WHEN blocker = $1 THEN blocked ELSE blocker END AS id FROM block WHERE blocker = $1 OR blocked = $1', [user.id]);
        const headers = new Headers(req.headers);
        headers.set('X-User-Id', user.id);
        headers.set('X-User-Name', encodeURIComponent(user.name));
        headers.set('X-User-Rating', String(rating.rating));
        headers.set('X-User-Avoid', JSON.stringify(blocks.rows.map((r) => r.id)));
        return env.MATCHMAKER.get(env.MATCHMAKER.idFromName('global')).fetch(new Request(req, { headers }));
      }
      if (path === '/api/rooms' && req.method === 'POST') {
        const body = await req.json<{ curve?: Curve }>().catch(() => ({} as { curve?: Curve }));
        const curve = CURVES.includes(body.curve as Curve) ? body.curve! : 'progressiva';
        for (let attempt = 0; attempt < 5; attempt++) {
          const code = roomCode();
          const stub = env.DUEL_ROOM.get(env.DUEL_ROOM.idFromName(code));
          const res = await stub.fetch('https://room/init', { method: 'POST', body: JSON.stringify({ code, curve }) });
          if (res.ok) return json({ code }, {}, h);
        }
        return json({ error: 'busy' }, { status: 503 }, h);
      }

      // ---- Safety and video ----
      if (path.startsWith('/api/users/') || path === '/api/me/blocked' || path === '/api/me/video' || path === '/api/turn') {
        if (path === '/api/me/blocked') return json(await listBlocked(pool, user), {}, h);
        if (path === '/api/me/video') return json(myVideoStatus(check.account.birthDate), {}, h);
        if (path === '/api/turn') {
          const st = myVideoStatus(check.account.birthDate);
          return st.ok ? json(await iceServers(env), {}, h) : json({ error: st.reason }, { status: 403 }, h);
        }
        const u = path.match(/^\/api\/users\/([A-Za-z0-9_-]{8,64})\/(block|unblock|report)$/);
        if (u && req.method === 'POST') {
          if (u[2] === 'block') return send(await blockUser(pool, user, u[1]!));
          if (u[2] === 'unblock') return send(await unblockUser(pool, user, u[1]!));
          return send(await reportUser(pool, user, u[1]!, await req.json<Record<string, unknown>>().catch(() => ({}))));
        }
        return json({ error: 'not-found' }, { status: 404 }, h);
      }

      // ---- Friends ----
      if (path.startsWith('/api/friends') || path.startsWith('/api/invites')) {
        const body = req.method === 'POST' ? await req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>)) : {};
        if (path === '/api/friends' && req.method === 'GET') return json(await friendsOverview(pool, user), {}, h);
        if (path === '/api/friends' && req.method === 'POST') return send(await addFriend(pool, user, body.code));
        if (path === '/api/invites' && req.method === 'POST') return send(await sendInvites(pool, user, body));
        const seen = path.match(/^\/api\/invites\/(\d{1,12})\/seen$/);
        if (seen && req.method === 'POST') return send(await markInviteSeen(pool, user, Number(seen[1])));
        const f = path.match(/^\/api\/friends\/([A-Za-z0-9_-]{8,64})\/(accept|remove)$/);
        if (f && req.method === 'POST') return send(f[2] === 'accept' ? await acceptFriend(pool, user, f[1]!) : await removeFriend(pool, user, f[1]!));
        return json({ error: 'not-found' }, { status: 404 }, h);
      }

      if (path === '/api/me/stats' && req.method === 'GET') return json(await onlineStats(pool, user), {}, h);

      // ---- Asynchronous duels ("in differita") and level ----
      if (path === '/api/me/duels' || path.startsWith('/api/duels')) {
        if (path === '/api/me/duels' && req.method === 'GET') return json(await myDuels(pool, user), {}, h);
        if (path === '/api/duels' && req.method === 'POST') {
          const body = await req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
          if (body.mode === 'random') return send(await startRandomDuel(pool, user));
          if (body.mode === 'friend') return send(await startFriendDuel(pool, user, body.friendId));
          return json({ error: 'bad-request' }, { status: 400 }, h);
        }
        const d = path.match(/^\/api\/duels\/([a-z0-9]{12})(?:\/(play|decline|entry))?$/);
        if (d && !d[2] && req.method === 'GET') return send(await getDuel(pool, user, d[1]!));
        if (d && d[2] && req.method === 'POST') {
          if (d[2] === 'play') return send(await playDuel(pool, user, d[1]!));
          if (d[2] === 'decline') return send(await declineDuel(pool, user, d[1]!));
          return send(await submitDuelEntry(pool, user, d[1]!, await req.json<Record<string, unknown>>().catch(() => ({}))));
        }
        return json({ error: 'not-found' }, { status: 404 }, h);
      }

      if (path === '/api/me/challenges' && req.method === 'GET') {
        return json(await myChallenges(pool, user), {}, h);
      }
      if (path === '/api/challenges' && req.method === 'POST') {
        const body = await req.json<{ curve?: string }>().catch(() => ({} as { curve?: string }));
        return json(await createChallenge(pool, user, body.curve), {}, h);
      }
      const m = path.match(/^\/api\/challenges\/([a-z0-9]{6,16})(\/entries)?$/);
      if (m && !m[2] && req.method === 'GET') {
        const c = await getChallenge(pool, m[1]!, user);
        return c ? json(c, {}, h) : json({ error: 'not-found' }, { status: 404 }, h);
      }
      if (m && m[2] && req.method === 'POST') {
        const r = await submitEntry(pool, m[1]!, user, await req.json<Record<string, unknown>>().catch(() => ({})));
        return json(r.body, { status: r.status }, h);
      }
      return json({ error: 'not-found' }, { status: 404 }, h);
    } catch (e) {
      // Internal error (e.g. database unreachable): JSON response with CORS, so the app can show it.
      console.error(e);
      return json({ error: 'server' }, { status: 500 }, h);
    } finally {
      ctx.waitUntil(pool.end());
    }
  },
} satisfies ExportedHandler<Env>;
