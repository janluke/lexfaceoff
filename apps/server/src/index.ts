import { betterAuth } from 'better-auth';
import { Pool } from 'pg';
import { roomCode, type Curve } from '@lexfaceoff/game-core';
import type { Env } from './env';
import { cors, json } from './http';
import { authOptions } from './auth-config';
import { createChallenge, getChallenge, myChallenges, submitEntry, type User } from './challenges';
import { ageOn } from '@lexfaceoff/game-core';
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

    // App web (se il Worker la serve: assets in wrangler.jsonc). La pagina principale
    // riceve l'anteprima del link d'invito; tutto il resto sono file statici.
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
    if (room) {
      // Il browser non può mandare header sul WebSocket: il token (facoltativo) arriva nella query.
      // Serve solo per il video: la stanza deve sapere chi sono i giocatori per controllare amicizia ed età.
      const headers = new Headers(req.headers);
      headers.delete('X-User-Id');
      const token = url.searchParams.get('token');
      if (token) {
        const pool = new Pool({ connectionString: env.HYPERDRIVE.connectionString, max: 1 });
        try {
          const session = await makeAuth(env, pool, req).api.getSession({ headers: new Headers({ Authorization: `Bearer ${token}` }) });
          if (session) headers.set('X-User-Id', session.user.id);
        } catch { /* senza database il duello funziona lo stesso, senza video */ } finally {
          ctx.waitUntil(pool.end());
        }
      }
      return env.DUEL_ROOM.get(env.DUEL_ROOM.idFromName(room[1]!)).fetch(new Request(req, { headers }));
    }

    // ---- Live random opponent: the account is required, and the level and blocks come from the database ----
    if (path === '/api/matchmaking/ws') {
      if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'websocket' }, { status: 426 }, h);
      const token = url.searchParams.get('token');
      if (!token) return json({ error: 'unauthorized' }, { status: 401 }, h);
      const pool = new Pool({ connectionString: env.HYPERDRIVE.connectionString, max: 1 });
      try {
        const session = await makeAuth(env, pool, req).api.getSession({ headers: new Headers({ Authorization: `Bearer ${token}` }) });
        if (!session) return json({ error: 'unauthorized' }, { status: 401 }, h);
        const uid = session.user.id;
        const rating = await getRating(pool, uid);
        const blocks = await pool.query(
          'SELECT CASE WHEN blocker = $1 THEN blocked ELSE blocker END AS id FROM block WHERE blocker = $1 OR blocked = $1', [uid]);
        const headers = new Headers(req.headers);
        headers.set('X-User-Id', uid);
        headers.set('X-User-Name', encodeURIComponent(session.user.name));
        headers.set('X-User-Rating', String(rating.rating));
        headers.set('X-User-Avoid', JSON.stringify(blocks.rows.map((r) => r.id)));
        return env.MATCHMAKER.get(env.MATCHMAKER.idFromName('global')).fetch(new Request(req, { headers }));
      } finally {
        ctx.waitUntil(pool.end());
      }
    }

    // ---- Account e sfide asincrone (Postgres) ----
    if (!path.startsWith('/api/auth/') && !path.startsWith('/api/challenges') && !path.startsWith('/api/friends')
      && !path.startsWith('/api/users/') && path !== '/api/me/blocked' && path !== '/api/me/video' && path !== '/api/turn'
      && path !== '/api/me/challenges' && !path.startsWith('/api/invites')
      && !path.startsWith('/api/duels') && path !== '/api/me/duels') {
      return json({ error: 'not-found' }, { status: 404 }, h);
    }
    const pool = new Pool({ connectionString: env.HYPERDRIVE.connectionString, max: 1 });
    try {
      const auth = makeAuth(env, pool, req);
      if (path.startsWith('/api/auth/')) {
        // Data di nascita: valida all'iscrizione, poi non si cambia più (il video è solo per maggiorenni).
        if (req.method === 'POST' && (path === '/api/auth/sign-up/email' || path === '/api/auth/update-user')) {
          const body = await req.clone().json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
          if ('birthDate' in body) {
            if (path === '/api/auth/update-user') return json({ error: 'birthdate-locked' }, { status: 400 }, h);
            if (ageOn(String(body.birthDate)) === null) return json({ error: 'birthdate-invalid' }, { status: 400 }, h);
          }
        }
        const res = await auth.handler(req);
        const out = new Response(res.body, res);
        for (const [k, v] of Object.entries(h)) out.headers.set(k, v);
        out.headers.set('Access-Control-Expose-Headers', 'set-auth-token');
        return out;
      }
      const session = await auth.api.getSession({ headers: req.headers });
      const user: User | null = session ? { id: session.user.id, name: session.user.name } : null;
      const needUser = () => json({ error: 'unauthorized' }, { status: 401 }, h);

      // ---- Sicurezza e video ----
      if (path.startsWith('/api/users/') || path === '/api/me/blocked' || path === '/api/me/video' || path === '/api/turn') {
        if (!user) return needUser();
        const send = (r: { status: number; body: unknown }) => json(r.body, { status: r.status }, h);
        if (path === '/api/me/blocked') return json(await listBlocked(pool, user), {}, h);
        if (path === '/api/me/video') return json(await myVideoStatus(pool, user), {}, h);
        if (path === '/api/turn') {
          const st = await myVideoStatus(pool, user);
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

      // ---- Asynchronous duels ("in differita") and level ----
      if (path === '/api/me/duels' || path.startsWith('/api/duels')) {
        if (!user) return needUser();
        const send = (r: { status: number; body: unknown }) => json(r.body, { status: r.status }, h);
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
    } catch (e) {
      // Errore interno (es. database non raggiungibile): risposta JSON con CORS, così l'app mostra l'errore.
      console.error(e);
      return json({ error: 'server' }, { status: 500 }, h);
    } finally {
      ctx.waitUntil(pool.end());
    }
  },
} satisfies ExportedHandler<Env>;
