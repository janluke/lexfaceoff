/**
 * Web addresses of the screens, so the browser's back/forward buttons (and the mouse ones),
 * reloading and bookmarks work. Only screens that can be rebuilt from the address alone have
 * one; a match and its results live in memory, so after a reload they fall back to the menu.
 *
 * Paths are part of the product (people see and share them), so they are in Italian like the
 * invite links (?stanza=, ?sfida=, ?amico=), which keep working as they are.
 */

/** A screen as it can be described by an address. */
export type Route =
  | { kind: 'home' }
  | { kind: 'offline' }
  | { kind: 'soloSetup' }
  | { kind: 'hotseatSetup' }
  | { kind: 'localTournaments' }
  | { kind: 'localTournament'; id: string }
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
  | { kind: 'profile' }
  | { kind: 'settings' }
  /** A match or its results: not restorable, but it gets its own history entry. */
  | { kind: 'match' }
  | { kind: 'results' };

/** Screens that need an account: opening their address goes through the sign-in first. */
export const ONLINE_ROUTES = new Set<Route['kind']>([
  'onlineMenu', 'matches', 'players', 'friendDuel', 'asyncSearch', 'liveSearch', 'duelResult', 'online',
  'challenges', 'challengeDetail', 'friends', 'onlineTournaments', 'organizeTournament', 'onlineTournament',
]);

const STATIC: [Route['kind'], string][] = [
  ['home', '/'],
  ['offline', '/offline'],
  ['soloSetup', '/offline/da-solo'],
  ['hotseatSetup', '/offline/due-giocatori'],
  ['localTournaments', '/offline/tornei'],
  ['onlineMenu', '/online'],
  ['matches', '/online/partite'],
  ['players', '/online/giocatori'],
  ['friendDuel', '/online/amico'],
  ['asyncSearch', '/online/casuale-differita'],
  ['liveSearch', '/online/casuale-diretta'],
  ['challenges', '/online/sfide'],
  ['friends', '/amici'],
  ['onlineTournaments', '/tornei'],
  ['organizeTournament', '/tornei/nuovo'],
  ['profile', '/profilo'],
  ['settings', '/impostazioni'],
  ['match', '/partita'],
  ['results', '/risultati'],
];
const PATH_OF = new Map(STATIC);
const KIND_OF = new Map(STATIC.map(([k, p]) => [p, k]));

/** Screens that carry an id in the address. */
const WITH_ID: [Route['kind'], string][] = [
  ['localTournament', '/offline/tornei/'],
  ['duelResult', '/online/duelli/'],
  ['online', '/online/stanza/'],
  ['challengeDetail', '/online/sfide/'],
  ['onlineTournament', '/tornei/'],
];

const enc = encodeURIComponent;

/**
 * The address of a screen, or null for screens without one (they keep the current address).
 * Accepts any screen object: kinds this file doesn't know simply have no address.
 */
export function pathOf(screen: { kind: string; id?: unknown; code?: unknown }): string | null {
  const kind = screen.kind as Route['kind'];
  if (kind === 'online') return typeof screen.code === 'string' && screen.code ? `/online/stanza/${enc(screen.code)}` : '/online/stanza';
  const prefix = WITH_ID.find(([k]) => k === kind)?.[1];
  if (prefix) return typeof screen.id === 'string' && screen.id ? prefix + enc(screen.id) : null;
  return PATH_OF.get(kind) ?? null;
}

/** The screen at an address, or null if the address is unknown. */
export function routeOf(pathname: string): Route | null {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const kind = KIND_OF.get(path);
  if (kind) return { kind } as Route;
  if (path === '/online/stanza') return { kind: 'online' };
  for (const [k, prefix] of WITH_ID) {
    if (!path.startsWith(prefix)) continue;
    const rest = path.slice(prefix.length);
    if (!rest || rest.includes('/')) continue;
    let id: string;
    try { id = decodeURIComponent(rest); } catch { return null; }
    return k === 'online' ? { kind: 'online', code: id.toUpperCase() } : { kind: k, id } as Route;
  }
  return null;
}
