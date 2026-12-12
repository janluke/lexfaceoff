import { Platform } from 'react-native';
import type { ClientMsg, RunClientMsg, RunServerMsg, ServerMsg } from '@lexfaceoff/game-core';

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

export interface Connection<Out = ClientMsg> {
  send(msg: Out): void;
  close(): void;
  /** Differenza stimata tra orologio del server e locale, in ms. */
  offset(): number;
}

type Pong = { t: 'pong'; c: number; s: number };
type Closing = { t: 'error'; code: string };

/**
 * WebSocket al server con riconnessione automatica e stima dello scarto di orologio (ping/pong).
 * `hello` è il primo messaggio a ogni (ri)connessione, se serve.
 */
function connectSocket<In extends { t: string }, Out>(path: string, hello: Out | null, handlers: {
  onMessage(msg: In): void;
  onStatus(s: 'connecting' | 'open' | 'closed' | 'error', detail?: string): void;
}): Connection<Out> {
  const base = serverUrl()!.replace(/^http/, 'ws');
  let ws: WebSocket | null = null;
  let closed = false;
  let retries = 0;
  let offset = 0;
  let bestRtt = Infinity;
  let pingTimer: ReturnType<typeof setInterval> | null = null;

  const open = () => {
    handlers.onStatus('connecting');
    ws = new WebSocket(`${base}${path}`);
    ws.onopen = () => {
      retries = 0;
      handlers.onStatus('open');
      if (hello) ws!.send(JSON.stringify(hello));
      const ping = () => ws?.readyState === 1 && ws.send(JSON.stringify({ t: 'ping', c: Date.now() }));
      ping();
      pingTimer = setInterval(ping, 5000);
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(String(e.data)) as In | Pong;
      if (msg.t === 'pong') {
        const p = msg as Pong;
        const now = Date.now();
        const rtt = now - p.c;
        if (rtt <= bestRtt * 1.5) { // tieni le misure con il ritardo più basso
          bestRtt = Math.min(bestRtt, rtt);
          offset = p.s - (p.c + rtt / 2);
        }
        return;
      }
      const code = (msg as unknown as Closing).code;
      if (msg.t === 'error' && (code === 'full' || code === 'not-found' || code === 'forbidden')) closed = true;
      handlers.onMessage(msg as In);
    };
    ws.onclose = (e) => {
      if (pingTimer) clearInterval(pingTimer);
      // 4000: another connection replaced this one.
      if (closed || e.code === 4000) return handlers.onStatus('closed');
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

const tokenQuery = (token: string | null) => (token ? `?token=${encodeURIComponent(token)}` : '');

/** Connessione WebSocket alla stanza di un duello dal vivo. */
export function connectRoom(code: string, pid: string, name: string, token: string | null, mic: boolean, handlers: {
  onMessage(msg: ServerMsg): void;
  onStatus(s: 'connecting' | 'open' | 'closed' | 'error', detail?: string): void;
}): Connection {
  return connectSocket<ServerMsg, ClientMsg>(`/api/rooms/${code}/ws${tokenQuery(token)}`, { t: 'hello', pid, name, mic }, handlers);
}

/** Connessione WebSocket a una partita in differita giocata sul server (duello, sfida, torneo). */
export function connectRun(runId: string, token: string | null, handlers: {
  onMessage(msg: RunServerMsg): void;
  onStatus(s: 'connecting' | 'open' | 'closed' | 'error', detail?: string): void;
}): Connection<RunClientMsg> {
  return connectSocket<RunServerMsg, RunClientMsg>(`/api/runs/${runId}/ws${tokenQuery(token)}`, null, handlers);
}
