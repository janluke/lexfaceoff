/**
 * In-app notifications shown behind the bell on the main menu.
 *
 * Notifications are derived from live state on the server (a pending friend request, an
 * unplayed challenge, a duel waiting for my turn...), so they disappear on their own once
 * the underlying thing is handled. The only stored state is when the user last opened the
 * panel, which decides what counts as "new".
 */

export type NotificationKind =
  | 'friend-request'
  | 'duel-invite'
  | 'challenge-invite'
  | 'match-turn'
  | 'duel-challenge'
  | 'tournament-invite'
  | 'tournament-turn';

/** Menu areas that show a small badge with how many things wait there. */
export type NotificationArea = 'online' | 'tournaments' | 'friends';

export interface NotificationPerson { id: string; name: string }

export interface AppNotification {
  /** Stable across polls, e.g. `invite:42` or `friend:<userId>`. */
  id: string;
  kind: NotificationKind;
  /** ISO time the notification appeared (request sent, invite received, turn started). */
  at: string;
  /** ISO time after which the action is no longer possible, if any. */
  expiresAt?: string;
  from?: NotificationPerson;
  /** What the action opens: challenge id, room code, duel id, tournament id. */
  ref: string;
  /** Tournament name, for tournament notifications. */
  title?: string;
  /** How many things this entry stands for (e.g. tournament matches to play), when more than one. */
  count?: number;
  /** Newer than the last time the panel was opened. */
  unread: boolean;
}

export interface NotificationsResponse {
  items: AppNotification[];
  unread: number;
}

export const NOTIFICATION_AREA: Record<NotificationKind, NotificationArea> = {
  'friend-request': 'friends',
  'duel-invite': 'online',
  'challenge-invite': 'online',
  'match-turn': 'online',
  'duel-challenge': 'online',
  'tournament-invite': 'tournaments',
  'tournament-turn': 'tournaments',
};

/** Kinds the user can dismiss from the panel without acting on them. */
export const DISMISSABLE: ReadonlySet<NotificationKind> = new Set(['duel-invite', 'challenge-invite']);

/**
 * Sorts newest first, drops expired items and duplicates (same id from two sources), and
 * marks as unread what appeared after `seenAt`.
 */
export function finalizeNotifications(
  items: Omit<AppNotification, 'unread'>[],
  seenAt: Date | null,
  now: Date = new Date(),
): NotificationsResponse {
  const byId = new Map<string, AppNotification>();
  for (const n of items) {
    if (n.expiresAt && Date.parse(n.expiresAt) <= now.getTime()) continue;
    if (byId.has(n.id)) continue;
    byId.set(n.id, { ...n, unread: !seenAt || Date.parse(n.at) > seenAt.getTime() });
  }
  const sorted = [...byId.values()].sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
  return { items: sorted, unread: sorted.filter((n) => n.unread).length };
}

/** How many notifications belong to each menu area (for the badges on the cards). */
export function countByArea(items: readonly AppNotification[]): Record<NotificationArea, number> {
  const out: Record<NotificationArea, number> = { online: 0, tournaments: 0, friends: 0 };
  for (const n of items) out[NOTIFICATION_AREA[n.kind]] += n.count ?? 1;
  return out;
}

export type TimeUnit = 'now' | 'minutes' | 'hours' | 'days';

/**
 * Rounds a time distance for display ("5 min ago", "expires in 2 h").
 * Under a minute is "now"; minutes up to an hour, hours up to a day, then days.
 */
export function timeDistance(fromMs: number, toMs: number): { unit: TimeUnit; count: number } {
  const min = Math.floor(Math.abs(toMs - fromMs) / 60_000);
  if (min < 1) return { unit: 'now', count: 0 };
  if (min < 60) return { unit: 'minutes', count: min };
  const h = Math.floor(min / 60);
  if (h < 24) return { unit: 'hours', count: h };
  return { unit: 'days', count: Math.floor(h / 24) };
}
