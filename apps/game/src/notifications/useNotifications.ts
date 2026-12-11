import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { countByArea, type AppNotification, type NotificationArea } from '@lexfaceoff/game-core';
import { playSound } from '../sound';
import { acceptFriend, closeInvite, dismissNotification, getNotifications, markNotificationsSeen, removeFriend } from '../game/api';

/** How often the list is refreshed while the app is in the foreground. */
const POLL_MS = 15_000;

export type NotificationAction = 'accept' | 'decline' | 'dismiss';

export interface Notifications {
  items: AppNotification[];
  /** Notifications that appeared after the panel was last opened (number on the bell). */
  unread: number;
  /** Notifications per menu area (small badges on the menu cards). */
  counts: Record<NotificationArea, number>;
  /** First load still running. */
  loading: boolean;
  /** Last refresh failed; `items` keeps the previous list. */
  error: string | null;
  refresh: () => Promise<void>;
  /** Call when the panel opens: the bell number goes back to zero. */
  markSeen: () => void;
  /** Answers a notification in place (friend request, dismissing an invite). */
  act: (n: AppNotification, action: NotificationAction) => Promise<void>;
}

const EMPTY: Record<NotificationArea, number> = { online: 0, tournaments: 0, friends: 0 };

/**
 * Notifications for the bell, kept fresh by polling while the app is visible.
 * `enabled` must be true only with a registered account: without one there is nothing to fetch.
 * `paused` stops polling (e.g. during a match) but keeps the last list.
 * A real-time channel can call `refresh()` on every event to update the bell immediately.
 */
export function useNotifications(enabled: boolean, { paused = false }: { paused?: boolean } = {}): Notifications {
  const [items, setItems] = useState<AppNotification[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(enabled);
  // `loading` stays true until the first answer after enabling; later refreshes keep the list on screen.
  const [error, setError] = useState<string | null>(null);
  // Ignore responses that arrive after a newer request (or after sign-out).
  const generation = useRef(0);
  // Unread count of the last answer; null until the first one (after enabling).
  const lastUnread = useRef<number | null>(null);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const gen = ++generation.current;
    try {
      const r = await getNotifications();
      if (gen !== generation.current) return;
      setItems(r.items);
      setUnread(r.unread);
      // A short chime when something new arrives (not for what was already there at start-up).
      if (lastUnread.current !== null && r.unread > lastUnread.current) playSound('notify');
      lastUnread.current = r.unread;
      setError(null);
    } catch (e) {
      if (gen === generation.current) setError((e as Error).message);
    } finally {
      if (gen === generation.current) setLoading(false);
    }
  }, [enabled]);

  useEffect(() => {
    generation.current++;
    lastUnread.current = null;
    if (enabled) return;
    setItems([]);
    setUnread(0);
    setError(null);
    setLoading(false);
  }, [enabled]);

  useEffect(() => {
    if (!enabled || paused) return;
    let timer: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      if (timer) return;
      void refresh();
      timer = setInterval(() => void refresh(), POLL_MS);
    };
    const stop = () => {
      if (timer) clearInterval(timer);
      timer = null;
    };
    if (AppState.currentState !== 'background') start();
    const sub = AppState.addEventListener('change', (s) => (s === 'active' ? start() : stop()));
    return () => {
      stop();
      sub.remove();
    };
  }, [enabled, paused, refresh]);

  const markSeen = useCallback(() => {
    if (!enabled) return;
    setUnread(0);
    if (lastUnread.current !== null) lastUnread.current = 0;
    void markNotificationsSeen().catch(() => {});
  }, [enabled]);

  const act = useCallback(async (n: AppNotification, action: NotificationAction) => {
    if (action === 'accept') await acceptFriend(n.ref);
    else if (action === 'decline') await removeFriend(n.ref);
    // A live duel invite is declined, so the friend waiting in the room knows at once.
    else if (n.kind === 'duel-invite') await closeInvite(Number(n.id.replace('invite:', '')), 'decline');
    else await dismissNotification(n.id);
    // Optimistic: the item disappears at once, the next refresh confirms it.
    setItems((list) => list.filter((x) => x.id !== n.id));
    if (n.unread) setUnread((u) => Math.max(0, u - 1));
    void refresh();
  }, [refresh]);

  const counts = useMemo(() => (items.length ? countByArea(items) : EMPTY), [items]);
  return { items, unread, counts, loading, error, refresh, markSeen, act };
}
