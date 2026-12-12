import { betterAuth } from 'better-auth';
import { Pool } from 'pg';
import { normalizeUsername, roomCode, type Curve } from '@lexfaceoff/game-core';
import type { Env } from './env';
import { cors, json } from './http';
import { authOptions } from './auth-config';
import { createChallenge, getChallenge, myChallenges, playChallenge, type User } from './challenges';
import { guardAuthRequest, onlineStats, profileHooks, requireAccount, usernameAvailable, type SessionUser } from './account';
import { blockUser, listBlocked, myVideoStatus, reportUser, unblockUser } from './safety';
import { iceServers } from './turn';
import { ogFor, rewriteOg } from './og';
import { acceptChallenge, cancelSeek, declineDuel, getDuel, getRating, myDuels, playDuel, startChallenge, startFriendDuel, startRandomDuel } from './duels';
import { runOpener, runOwner } from './runs';
import { onlinePlayers } from './players';
import {
  acceptFriend, addFriend, closeInvite, friendsOverview, markInviteSeen, removeFriend, sendInvites, setHidePresence,
} from './friends';
import { hub, presenceMap, pushTo } from './live';
import { dismissNotification, listNotifications, markNotificationsSeen } from './notifications';
import {
  cancelTournament, createTournamentFor, editTournament, getTournament, myTournaments, playTournamentMatch, respondToInvite, startLiveMatch,
  startTournament,
} from './tournaments';

export { DuelRoom } from './duel-room';
export { SoloRun } from './solo-run';
export { UserHub } from './live';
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
          const bad = await guardAuthRequest(path, body, current, (name, except) => usernameAvailable(pool, name, except));
          if (bad) return json({ error: bad.error }, { status: bad.status }, h);
        }
        const res = await auth.handler(req);
        const out = new Response(res.body, res);
        for (const [k, v] of Object.entries(h)) out.headers.set(k, v);
        out.headers.set('Access-Control-Expose-Headers', 'set-auth-token');
        return out;
      }
      // Username check while typing in the sign-up form, before there is an account.
      if (path === '/api/username' && req.method === 'GET') {
        const name = normalizeUsername(url.searchParams.get('name'));
        if (!name) return json({ valid: false, available: false }, {}, h);
        const session = await auth.api.getSession({ headers: req.headers });
        return json({ valid: true, available: await usernameAvailable(pool, name, session?.user.id) }, {}, h);
      }
      // The room WebSocket: the browser cannot send headers there, so the token comes in the query.
      const room = path.match(/^\/api\/rooms\/([A-Z2-9]{4,8})\/ws$/);
      const matchmaking = path === '/api/matchmaking/ws';
      const liveSocket = path === '/api/live';
      const runSocket = path.match(/^\/api\/runs\/([a-z0-9]{20})\/ws$/);
      const token = room || liveSocket || matchmaking || runSocket ? url.searchParams.get('token') : null;
      const check = await requireAccount(auth, token ? new Headers({ Authorization: `Bearer ${token}` }) : req.headers);
      if (!check.ok) return json({ error: check.error }, { status: check.status }, h);
      const user: User = check.user;
      const send = (r: { status: number; body: unknown }) => json(r.body, { status: r.status }, h);
      const openRun = runOpener(env);

      // ---- Games in differita played on the server: only their owner may connect ----
      if (runSocket) {
        if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'websocket-expected' }, { status: 426 }, h);
        if ((await runOwner(pool, runSocket[1]!)) !== user.id) return json({ error: 'not-found' }, { status: 404 }, h);
        const headers = new Headers(req.headers);
        headers.set('X-User-Id', user.id);
        return env.SOLO_RUN.get(env.SOLO_RUN.idFromName(runSocket[1]!)).fetch(new Request(req, { headers }));
      }

      // ---- Live channel: friends' presence and real-time invites (UserHub, one per user) ----
      if (liveSocket) {
        if (req.headers.get('Upgrade') !== 'websocket') return json({ error: 'websocket-expected' }, { status: 426 }, h);
        const headers = new Headers(req.headers);
        headers.set('X-User-Id', user.id);
        return hub(env, user.id).fetch(new Request(req, { headers }));
      }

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
          if (u[2] !== 'unblock') ctx.waitUntil(Promise.all([pushTo(env, u[1]!, { t: 'friends' }), pushTo(env, user.id, { t: 'friends' })]));
          if (u[2] === 'block') return send(await blockUser(pool, user, u[1]!));
          if (u[2] === 'unblock') return send(await unblockUser(pool, user, u[1]!));
          return send(await reportUser(pool, user, u[1]!, await req.json<Record<string, unknown>>().catch(() => ({}))));
        }
        return json({ error: 'not-found' }, { status: 404 }, h);
      }

      // ---- Friends ----
      if (path.startsWith('/api/friends') || path.startsWith('/api/invites')) {
        const body = req.method === 'POST' ? await req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>)) : {};
        if (path === '/api/friends' && req.method === 'GET') return json(await friendsOverview(pool, user, () => presenceMap(env, pool, user.id)), {}, h);
        if (path === '/api/friends' && req.method === 'POST') {
          const r = await addFriend(pool, user, body.code);
          if (r.other) ctx.waitUntil(Promise.all([pushTo(env, r.other, { t: 'friends' }), pushTo(env, user.id, { t: 'friends' })]));
          return send(r);
        }
        if (path === '/api/invites' && req.method === 'POST') {
          const r = await sendInvites(pool, user, body);
          if (r.sent) {
            const { kind, ref, created } = r.sent;
            const from = { id: user.id, name: user.name };
            ctx.waitUntil(Promise.all(created.map((c) => pushTo(env, c.to, {
              t: 'invite', invite: { id: c.id, kind, ref, from, at: new Date(c.at).toISOString() },
            }))));
          }
          return send(r);
        }
        const inv = path.match(/^\/api\/invites\/(\d{1,12})\/(seen|accept|decline|cancel)$/);
        if (inv && req.method === 'POST') {
          if (inv[2] === 'seen') return send(await markInviteSeen(pool, user, Number(inv[1])));
          const action = inv[2] as 'accept' | 'decline' | 'cancel';
          const closed = await closeInvite(pool, user, Number(inv[1]), action);
          if (!closed) return json({ error: 'not-found' }, { status: 404 }, h);
          const reason = action === 'accept' ? 'accepted' : action === 'decline' ? 'declined' : 'cancelled';
          ctx.waitUntil(pushTo(env, closed.other, {
            t: 'invite-closed', id: Number(inv[1]), ref: closed.ref, reason, by: { id: user.id, name: user.name },
          }));
          return json({ ok: true }, {}, h);
        }
        const f = path.match(/^\/api\/friends\/([A-Za-z0-9_-]{8,64})\/(accept|remove)$/);
        if (f && req.method === 'POST') {
          const r = f[2] === 'accept' ? await acceptFriend(pool, user, f[1]!) : await removeFriend(pool, user, f[1]!);
          ctx.waitUntil(Promise.all([pushTo(env, f[1]!, { t: 'friends' }), pushTo(env, user.id, { t: 'friends' })]));
          return send(r);
        }
        return json({ error: 'not-found' }, { status: 404 }, h);
      }

      if (path === '/api/me/presence' && req.method === 'POST') {
        const r = await setHidePresence(pool, user, (await req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>))).hidden);
        if (r.status === 200) await hub(env, user.id).setHidden(r.body.hidden as boolean);
        return json(r.body, { status: r.status }, h);
      }

      // ---- Notifications (bell on the main menu) ----
      if (path.startsWith('/api/me/notifications')) {
        if (path === '/api/me/notifications' && req.method === 'GET') return json(await listNotifications(pool, user), {}, h);
        if (path === '/api/me/notifications/seen' && req.method === 'POST') return send(await markNotificationsSeen(pool, user));
        if (path === '/api/me/notifications/dismiss' && req.method === 'POST') {
          const body = await req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
          return send(await dismissNotification(pool, user, body.id));
        }
        return json({ error: 'not-found' }, { status: 404 }, h);
      }

      if (path === '/api/me/stats' && req.method === 'GET') return json(await onlineStats(pool, user), {}, h);

      // ---- Players online you can challenge ("Sfida un giocatore") ----
      if (path === '/api/players' && req.method === 'GET') {
        const r = Number(url.searchParams.get('range'));
        return json(await onlinePlayers(pool, user, Number.isInteger(r) && r > 0 && r <= 2000 ? r : null), {}, h);
      }

      // ---- Asynchronous duels ("in differita") and level ----
      if (path === '/api/me/duels' || path.startsWith('/api/duels')) {
        // The other player's duels changed (paired, challenged, answered): their open app refreshes.
        const paired = (other: string) => ctx.waitUntil(pushTo(env, other, { t: 'duels' }));
        if (path === '/api/me/duels' && req.method === 'GET') return json(await myDuels(pool, user, paired), {}, h);
        if (path === '/api/duels/seek/cancel' && req.method === 'POST') return send(await cancelSeek(pool, user));
        if (path === '/api/duels' && req.method === 'POST') {
          const body = await req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>));
          if (body.mode === 'random') return send(await startRandomDuel(pool, user, body.range, paired));
          if (body.mode === 'challenge') return send(await startChallenge(pool, user, body.to, paired));
          if (body.mode === 'friend') return send(await startFriendDuel(pool, openRun, user, body.friendId));
          return json({ error: 'bad-request' }, { status: 400 }, h);
        }
        const d = path.match(/^\/api\/duels\/([a-z0-9]{12})(?:\/(play|accept|decline))?$/);
        if (d && !d[2] && req.method === 'GET') return send(await getDuel(pool, user, d[1]!));
        if (d && d[2] && req.method === 'POST') {
          if (d[2] === 'play') return send(await playDuel(pool, openRun, user, d[1]!));
          if (d[2] === 'accept') return send(await acceptChallenge(pool, user, d[1]!, paired));
          return send(await declineDuel(pool, user, d[1]!, paired));
        }
        return json({ error: 'not-found' }, { status: 404 }, h);
      }

      // ---- Online tournaments between friends ----
      if (path.startsWith('/api/tournaments')) {
        const body = req.method === 'POST' ? await req.json<Record<string, unknown>>().catch(() => ({} as Record<string, unknown>)) : {};
        if (path === '/api/tournaments' && req.method === 'GET') return json(await myTournaments(pool, user), {}, h);
        if (path === '/api/tournaments' && req.method === 'POST') return send(await createTournamentFor(pool, user, body));
        const t = path.match(/^\/api\/tournaments\/([a-z0-9]{6,16})(?:\/(join|decline|start|cancel|edit)|\/matches\/(r\d{1,2}-\d{1,2})(\/play|\/live))?$/);
        if (!t) return json({ error: 'not-found' }, { status: 404 }, h);
        const [, id, action, matchId, entry] = t as unknown as [string, string, string?, string?, string?];
        if (!action && !matchId && req.method === 'GET') return send(await getTournament(pool, user, id));
        if (action && req.method === 'POST') {
          if (action === 'join' || action === 'decline') return send(await respondToInvite(pool, user, id, action === 'join'));
          if (action === 'start') return send(await startTournament(pool, user, id));
          if (action === 'edit') return send(await editTournament(pool, user, id, body));
          return send(await cancelTournament(pool, user, id));
        }
        if (matchId && entry === '/play' && req.method === 'POST') return send(await playTournamentMatch(pool, openRun, user, id, matchId));
        if (matchId && entry === '/live' && req.method === 'POST') {
          // Live: a duel room reserved to the two players, then the usual live invite to the opponent.
          const r = await startLiveMatch(pool, user, id, matchId, async (uids) => {
            for (let attempt = 0; attempt < 5; attempt++) {
              const code = roomCode();
              const res = await env.DUEL_ROOM.get(env.DUEL_ROOM.idFromName(code)).fetch('https://room/init', {
                method: 'POST', body: JSON.stringify({ code, curve: 'progressiva', tournament: { id, matchId, uids } }),
              });
              if (res.ok) return code;
            }
            throw new Error('busy');
          });
          if (r.invite) {
            const inv = await sendInvites(pool, user, { to: [r.invite], kind: 'duel', ref: (r.body as { code: string }).code });
            if (inv.sent) {
              const { kind, ref, created } = inv.sent;
              ctx.waitUntil(Promise.all(created.map((c) => pushTo(env, c.to, {
                t: 'invite', invite: { id: c.id, kind, ref, from: { id: user.id, name: user.name }, at: new Date(c.at).toISOString() },
              }))));
              (r.body as Record<string, unknown>).inviteId = created[0]?.id;
            }
          }
          return send(r);
        }
        return json({ error: 'not-found' }, { status: 404 }, h);
      }

      if (path === '/api/me/challenges' && req.method === 'GET') {
        return json(await myChallenges(pool, user), {}, h);
      }
      if (path === '/api/challenges' && req.method === 'POST') {
        return send(await createChallenge(pool, user, await req.json<Record<string, unknown>>().catch(() => ({}))));
      }
      const m = path.match(/^\/api\/challenges\/([a-z0-9]{6,16})(\/play)?$/);
      if (m && !m[2] && req.method === 'GET') {
        const c = await getChallenge(pool, m[1]!, user);
        return c ? json(c, {}, h) : json({ error: 'not-found' }, { status: 404 }, h);
      }
      if (m && m[2] && req.method === 'POST') return send(await playChallenge(pool, openRun, user, m[1]!));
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
