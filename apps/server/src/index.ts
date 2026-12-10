import { betterAuth } from 'better-auth';
import { Pool } from 'pg';
import { roomCode, type Curve } from '@lexfaceoff/game-core';
import type { Env } from './env';
import { cors, json } from './http';
import { authOptions } from './auth-config';
import { createChallenge, getChallenge, myChallenges, submitEntry, type User } from './challenges';
import { acceptFriend, addFriend, friendsOverview, markInviteSeen, removeFriend, sendInvites } from './friends';

export { DuelRoom } from './duel-room';

const CURVES: Curve[] = ['facile', 'progressiva', 'difficile'];

function makeAuth(env: Env, pool: Pool, req: Request) {
  const allowed = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim());
  const origin = req.headers.get('Origin');
  return betterAuth(authOptions(pool, {
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.PUBLIC_URL,
    // "*" (solo in sviluppo) accetta l'origine della richiesta.
    trustedOrigins: allowed.includes('*') ? (origin ? [origin] : []) : allowed,
    google: env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET ? { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } : undefined,
  }));
}

export default {
  async fetch(req: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(req.url);
    const h = cors(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });
    const path = url.pathname;

    if (path === '/api/health') return json({ ok: true }, {}, h);

    // ---- Duelli online (Durable Objects, nessun database) ----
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
    const room = path.match(/^\/api\/rooms\/([A-Z2-9]{4,8})\/ws$/);
    if (room) return env.DUEL_ROOM.get(env.DUEL_ROOM.idFromName(room[1]!)).fetch(req);

    // ---- Account e sfide asincrone (Postgres) ----
    if (!path.startsWith('/api/auth/') && !path.startsWith('/api/challenges') && !path.startsWith('/api/friends')
      && path !== '/api/me/challenges' && !path.startsWith('/api/invites')) {
      return json({ error: 'not-found' }, { status: 404 }, h);
    }
    const pool = new Pool({ connectionString: env.HYPERDRIVE.connectionString, max: 1 });
    try {
      const auth = makeAuth(env, pool, req);
      if (path.startsWith('/api/auth/')) {
        const res = await auth.handler(req);
        const out = new Response(res.body, res);
        for (const [k, v] of Object.entries(h)) out.headers.set(k, v);
        out.headers.set('Access-Control-Expose-Headers', 'set-auth-token');
        return out;
      }
      const session = await auth.api.getSession({ headers: req.headers });
      const user: User | null = session ? { id: session.user.id, name: session.user.name } : null;
      const needUser = () => json({ error: 'unauthorized' }, { status: 401 }, h);

      // ---- Amici ----
      if (path.startsWith('/api/friends') || path.startsWith('/api/invites')) {
        if (!user) return needUser();
        const body = req.method === 'POST' ? await req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>)) : {};
        const send = (r: { status: number; body: unknown }) => json(r.body, { status: r.status }, h);
        if (path === '/api/friends' && req.method === 'GET') return json(await friendsOverview(pool, user), {}, h);
        if (path === '/api/friends' && req.method === 'POST') return send(await addFriend(pool, user, body.code));
        if (path === '/api/invites' && req.method === 'POST') return send(await sendInvites(pool, user, body));
        const seen = path.match(/^\/api\/invites\/(\d{1,12})\/seen$/);
        if (seen && req.method === 'POST') return send(await markInviteSeen(pool, user, Number(seen[1])));
        const f = path.match(/^\/api\/friends\/([A-Za-z0-9_-]{8,64})\/(accept|remove)$/);
        if (f && req.method === 'POST') return send(f[2] === 'accept' ? await acceptFriend(pool, user, f[1]!) : await removeFriend(pool, user, f[1]!));
        return json({ error: 'not-found' }, { status: 404 }, h);
      }

      if (path === '/api/me/challenges' && req.method === 'GET') {
        return user ? json(await myChallenges(pool, user), {}, h) : needUser();
      }
      if (path === '/api/challenges' && req.method === 'POST') {
        if (!user) return needUser();
        const body = await req.json<{ curve?: string }>().catch(() => ({} as { curve?: string }));
        return json(await createChallenge(pool, user, body.curve), {}, h);
      }
      const m = path.match(/^\/api\/challenges\/([a-z0-9]{6,16})(\/entries)?$/);
      if (m && !m[2] && req.method === 'GET') {
        const c = await getChallenge(pool, m[1]!, user);
        return c ? json(c, {}, h) : json({ error: 'not-found' }, { status: 404 }, h);
      }
      if (m && m[2] && req.method === 'POST') {
        if (!user) return needUser();
        const r = await submitEntry(pool, m[1]!, user, await req.json<Record<string, unknown>>().catch(() => ({})));
        return json(r.body, { status: r.status }, h);
      }
      return json({ error: 'not-found' }, { status: 404 }, h);
    } finally {
      ctx.waitUntil(pool.end());
    }
  },
} satisfies ExportedHandler<Env>;
