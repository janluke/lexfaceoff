import { Platform } from 'react-native';
import type { ClientMsg, Curve, ServerMsg } from '@lexfaceoff/game-core';

/** Indirizzo del server dei duelli: EXPO_PUBLIC_SERVER_URL, o il server locale in sviluppo. */
export function serverUrl(): string | null {
  const env = process.env.EXPO_PUBLIC_SERVER_URL;
  // "/" = stesso indirizzo dell'app web (il Worker serve sia l'app sia le API).
  if (env === '/' && Platform.OS === 'web' && typeof location !== 'undefined') return location.origin;
  if (env) return env.replace(/\/$/, '');
  if (Platform.OS === 'web' && typeof location !== 'undefined' && /^(localhost|127\.|192\.168\.|10\.)/.test(location.hostname)) {
    return `${location.protocol}//${location.hostname}:8787`;
  }
  return null;
}

export async function createRoom(curve: Curve): Promise<string> {
  const res = await fetch(`${serverUrl()}/api/rooms`, { method: 'POST', body: JSON.stringify({ curve }), headers: { 'Content-Type': 'application/json' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return ((await res.json()) as { code: string }).code;
}

export interface Connection {
  send(msg: ClientMsg): void;
  close(): void;
  /** Differenza stimata tra orologio del server e locale, in ms. */
  offset(): number;
}

/** Connessione WebSocket alla stanza, con riconnessione automatica e stima dello scarto di orologio. */
export function connectRoom(code: string, pid: string, name: string, token: string | null, handlers: {
  onMessage(msg: ServerMsg): void;
  onStatus(s: 'connecting' | 'open' | 'closed' | 'error', detail?: string): void;
}): Connection {
  const base = serverUrl()!.replace(/^http/, 'ws');
  let ws: WebSocket | null = null;
  let closed = false;
  let retries = 0;
  let offset = 0;
  let bestRtt = Infinity;
  let pingTimer: ReturnType<typeof setInterval> | null = null;

  const open = () => {
    handlers.onStatus('connecting');
    ws = new WebSocket(`${base}/api/rooms/${code}/ws${token ? `?token=${encodeURIComponent(token)}` : ''}`);
    ws.onopen = () => {
      retries = 0;
      handlers.onStatus('open');
      ws!.send(JSON.stringify({ t: 'hello', pid, name } satisfies ClientMsg));
      const ping = () => ws?.readyState === 1 && ws.send(JSON.stringify({ t: 'ping', c: Date.now() } satisfies ClientMsg));
      ping();
      pingTimer = setInterval(ping, 5000);
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(String(e.data)) as ServerMsg;
      if (msg.t === 'pong') {
        const now = Date.now();
        const rtt = now - msg.c;
        if (rtt <= bestRtt * 1.5) { // tieni le misure con il ritardo più basso
          bestRtt = Math.min(bestRtt, rtt);
          offset = msg.s - (msg.c + rtt / 2);
        }
        return;
      }
      if (msg.t === 'error' && (msg.code === 'full' || msg.code === 'not-found')) closed = true;
      handlers.onMessage(msg);
    };
    ws.onclose = () => {
      if (pingTimer) clearInterval(pingTimer);
      if (closed) return handlers.onStatus('closed');
      if (retries++ < 8) setTimeout(open, Math.min(4000, 500 * retries));
      else handlers.onStatus('error', 'disconnected');
    };
  };
  open();

  return {
    send(msg) {
      if (ws?.readyState === 1) ws.send(JSON.stringify(msg));
    },
    close() {
      closed = true;
      ws?.close();
    },
    offset: () => offset,
  };
}
