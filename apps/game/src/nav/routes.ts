/**
 * Web addresses of the screens, so the browser's back/forward buttons (and the mouse ones),
 * reloading and bookmarks work. Only screens that can be rebuilt from the address alone have
 * one; a match and its results live in memory, so after a reload they fall back to the menu.
 *
 * Paths are in English whatever the interface language: one set of addresses, so a shared link
 * works for everyone. Invite links use query parameters (?room=, ?challenge=, ?friend=), read at
 * startup by App.tsx.
 */

/** A screen as it can be described by an address. */
export type Route =
  | { kind: 'home' }
  | { kind: 'offline' }
  | { kind: 'soloSetup' }
  | { kind: 'hotseatSetup' }
  | { kind: 'localTournaments' }
  | { kind: 'localTournament'; id: string }
  | { kind: 'localTournamentForm' }
  | { kind: 'editLocalTournament'; id: string }
  | { kind: 'onlineMenu' }
  | { kind: 'matches' }
  | { kind: 'players' }
  | { kind: 'friendDuel' }
  | { kind: 'asyncSearch' }
  | { kind: 'liveSearch' }
  | { kind: 'duelResult'; id: string }
  | { kind: 'online'; code?: string }
  | { kind: 'challenges' }
  | { kind: 'challengeDetail'; id: string }
  | { kind: 'friends' }
  | { kind: 'onlineTournaments' }
  | { kind: 'organizeTournament' }
  | { kind: 'onlineTournament'; id: string }
  | { kind: 'editOnlineTournament'; id: string }
  | { kind: 'profile' }
  | { kind: 'settings' }
  /** A match or its results: not restorable, but it gets its own history entry. */
  | { kind: 'match' }
  | { kind: 'results' };

/** Screens that need an account: opening their address goes through the sign-in first. */
export const ONLINE_ROUTES = new Set<Route['kind']>([
  'onlineMenu', 'matches', 'players', 'friendDuel', 'asyncSearch', 'liveSearch', 'duelResult', 'online',
  'challenges', 'challengeDetail', 'friends', 'onlineTournaments', 'organizeTournament', 'onlineTournament',
  'editOnlineTournament',
]);

const STATIC: [Route['kind'], string][] = [
  ['home', '/'],
  ['offline', '/offline'],
  ['soloSetup', '/offline/solo'],
  ['hotseatSetup', '/offline/two-players'],
  ['localTournaments', '/offline/tournaments'],
  ['localTournamentForm', '/offline/tournaments/new'],
  ['onlineMenu', '/online'],
  ['matches', '/online/matches'],
  ['players', '/online/players'],
  ['friendDuel', '/online/friend-duel'],
  ['asyncSearch', '/online/random-async'],
  ['liveSearch', '/online/random-live'],
  ['challenges', '/online/challenges'],
  ['friends', '/friends'],
  ['onlineTournaments', '/tournaments'],
  ['organizeTournament', '/tournaments/new'],
  ['profile', '/profile'],
  ['settings', '/settings'],
  ['match', '/match'],
  ['results', '/results'],
];
const PATH_OF = new Map(STATIC);
const KIND_OF = new Map(STATIC.map(([k, p]) => [p, k]));

/** Screens that carry an id in the address (an optional suffix after it). */
const WITH_ID: [Route['kind'], string, string?][] = [
  ['editLocalTournament', '/offline/tournaments/', '/edit'],
  ['editOnlineTournament', '/tournaments/', '/edit'],
  ['localTournament', '/offline/tournaments/'],
  ['duelResult', '/online/duels/'],
  ['online', '/online/room/'],
  ['challengeDetail', '/online/challenges/'],
  ['onlineTournament', '/tournaments/'],
];

const enc = encodeURIComponent;

/**
 * The address of a screen, or null for screens without one (they keep the current address).
 * Accepts any screen object: kinds this file doesn't know simply have no address.
 */
export function pathOf(screen: { kind: string; id?: unknown; code?: unknown }): string | null {
  const kind = screen.kind as Route['kind'];
  if (kind === 'online') return typeof screen.code === 'string' && screen.code ? `/online/room/${enc(screen.code)}` : '/online/room';
  const withId = WITH_ID.find(([k]) => k === kind);
  if (withId) return typeof screen.id === 'string' && screen.id ? withId[1] + enc(screen.id) + (withId[2] ?? '') : null;
  return PATH_OF.get(kind) ?? null;
}

/** The screen at an address, or null if the address is unknown. */
export function routeOf(pathname: string): Route | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const kind = KIND_OF.get(path);
  if (kind) return { kind } as Route;
  if (path === '/online/room') return { kind: 'online' };
  for (const [k, prefix, suffix = ''] of WITH_ID) {
    if (!path.startsWith(prefix) || !path.endsWith(suffix)) continue;
    const rest = path.slice(prefix.length, path.length - suffix.length);
    if (!rest || rest.includes('/')) continue;
    let id: string;
    try { id = decodeURIComponent(rest); } catch { return null; }
    return k === 'online' ? { kind: 'online', code: id.toUpperCase() } : { kind: k, id } as Route;
  }
  return null;
}
