import { roomCode, type Curve } from '@lexfaceoff/game-core';
import type { Env } from './env';
import { cors, json } from './http';

export { DuelRoom } from './duel-room';

const CURVES: Curve[] = ['facile', 'progressiva', 'difficile'];

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const h = cors(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: h });

    if (url.pathname === '/api/health') return json({ ok: true }, {}, h);

    // Crea una stanza di duello e restituisce il codice da condividere.
    if (url.pathname === '/api/rooms' && req.method === 'POST') {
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

    // WebSocket della stanza.
    const m = url.pathname.match(/^\/api\/rooms\/([A-Z2-9]{4,8})\/ws$/);
    if (m) {
      const stub = env.DUEL_ROOM.get(env.DUEL_ROOM.idFromName(m[1]!));
      return stub.fetch(req);
    }

    return json({ error: 'not-found' }, { status: 404 }, h);
  },
} satisfies ExportedHandler<Env>;
