import { useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState, Platform } from 'react-native';
import { LIVE_PING, LIVE_PONG, type FriendPresence, type LiveClientMsg, type LiveEvent } from '@lexfaceoff/game-core';
import { serverUrl } from '../game/online';
import { getToken } from '../game/api';

const PING_MS = 25_000;
const MAX_BACKOFF_MS = 30_000;

type Listener = (e: LiveEvent) => void;

/**
 * The app's live channel to the server (one WebSocket per signed-in app): friends' presence and real-time invites.
 * A single instance for the whole app; screens read it through the hooks below.
 */
class LiveChannel {
  private ws: WebSocket | null = null;
  private wanted = false;
  private retries = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setInterval> | null = null;
  private listeners = new Set<Listener>();
  private storeListeners = new Set<() => void>();
  private presence: Readonly<Record<string, FriendPresence>> = {};
  private connected = false;

  /** Opens the channel (if there is a session) and keeps it open until stop(). */
  start() {
    if (this.wanted) return;
    this.wanted = true;
    void this.open();
  }

  stop() {
    this.wanted = false;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.ws?.close();
    this.ws = null;
    this.setConnected(false);
  }

  /** Reconnects now (e.g. after signing in, or when the app comes back to the foreground). */
  restart() {
    if (!this.wanted) return;
    this.ws?.close();
    this.ws = null;
    this.retries = 0;
    void this.open();
  }

  /** Asks the server for a fresh presence snapshot (e.g. after the friends list changed). */
  sync() {
    this.send({ t: 'sync' });
  }

  on(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  subscribe = (cb: () => void) => {
    this.storeListeners.add(cb);
    return () => this.storeListeners.delete(cb);
  };

  getPresence = () => this.presence;
  isConnected = () => this.connected;

  private send(msg: LiveClientMsg) {
    if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(msg));
  }

  private async open() {
    const base = serverUrl();
    const token = await getToken().catch(() => null);
    if (!this.wanted || this.ws || !base || !token) return;
    const ws = new WebSocket(`${base.replace(/^http/, 'ws')}/api/live?token=${encodeURIComponent(token)}`);
    this.ws = ws;
    ws.onopen = () => {
      this.retries = 0;
      this.setConnected(true);
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = setInterval(() => ws.readyState === 1 && ws.send(LIVE_PING), PING_MS);
    };
    ws.onmessage = (e) => {
      if (e.data === LIVE_PONG) return;
      let event: LiveEvent;
      try {
        event = JSON.parse(String(e.data));
      } catch {
        return;
      }
      if (event.t === 'presence-all') this.setPresence(event.friends);
      else if (event.t === 'presence') this.setPresence({ ...this.presence, [event.id]: event.presence });
      else if (event.t === 'friends') this.sync();
      this.listeners.forEach((l) => l(event));
    };
    ws.onclose = () => {
      if (this.pingTimer) clearInterval(this.pingTimer);
      this.pingTimer = null;
      if (this.ws === ws) this.ws = null;
      this.setConnected(false);
      if (!this.wanted || this.ws) return;
      const delay = Math.min(MAX_BACKOFF_MS, 1000 * 2 ** this.retries++);
      this.retryTimer = setTimeout(() => void this.open(), delay);
    };
  }

  private setPresence(p: Record<string, FriendPresence>) {
    this.presence = p;
    this.storeListeners.forEach((l) => l());
  }

  private setConnected(c: boolean) {
    if (this.connected === c) return;
    this.connected = c;
    this.storeListeners.forEach((l) => l());
  }
}

export const live = new LiveChannel();

/**
 * Keeps the live channel open while `enabled` (a signed-in account). On phones it closes in the background,
 * so friends do not see you online while the app is not in use.
 */
export function useLiveChannel(enabled: boolean) {
  useEffect(() => {
    if (!enabled) return;
    live.start();
    // A browser tab in the background is still "open": only phones go offline in the background.
    if (Platform.OS === 'web') return () => live.stop();
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        live.start();
        live.restart();
      } else if (s === 'background') live.stop();
    });
    return () => {
      sub.remove();
      live.stop();
    };
  }, [enabled]);
}

/** Friends' presence, live. */
export function usePresence(): Readonly<Record<string, FriendPresence>> {
  return useSyncExternalStore(live.subscribe, live.getPresence, live.getPresence);
}

export function useLiveConnected(): boolean {
  return useSyncExternalStore(live.subscribe, live.isConnected, live.isConnected);
}

/** Calls `handler` for every live event; the latest handler is always used. */
export function useLiveEvents(handler: (e: LiveEvent) => void) {
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => live.on((e) => ref.current(e)), []);
}
