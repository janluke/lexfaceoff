import { describe, expect, it } from 'vitest';
import { pathOf, routeOf } from '../src/nav/routes';
import { Navigator, type HistoryHost } from '../src/nav/navigator';

describe('routes', () => {
  it.each([
    [{ kind: 'home' }, '/'],
    [{ kind: 'soloSetup' }, '/offline/solo'],
    [{ kind: 'matches' }, '/online/matches'],
    [{ kind: 'organizeTournament' }, '/tournaments/new'],
    [{ kind: 'onlineTournament', id: '42' }, '/tournaments/42'],
    [{ kind: 'localTournament', id: 'a b' }, '/offline/tournaments/a%20b'],
    [{ kind: 'online', code: 'ABCD' }, '/online/room/ABCD'],
    [{ kind: 'online' }, '/online/room'],
    [{ kind: 'duelResult', id: '7' }, '/online/duels/7'],
    [{ kind: 'localTournamentForm' }, '/offline/tournaments/new'],
    [{ kind: 'editLocalTournament', id: 'x1' }, '/offline/tournaments/x1/edit'],
    [{ kind: 'editOnlineTournament', id: '42' }, '/tournaments/42/edit'],
  ] as const)('%o <-> %s', (route, path) => {
    expect(pathOf(route)).toBe(path);
    expect(routeOf(path)).toEqual(route);
  });

  it('has no address for unknown screens', () => {
    expect(pathOf({ kind: 'loading' })).toBeNull();
    expect(pathOf({ kind: 'onlineTournament' })).toBeNull();
  });

  it('reads trailing slashes, room codes in any case, rejects unknown addresses', () => {
    expect(routeOf('/offline/')).toEqual({ kind: 'offline' });
    expect(routeOf('/online/room/abcd')).toEqual({ kind: 'online', code: 'ABCD' });
    expect(routeOf('/nope')).toBeNull();
    expect(routeOf('/tournaments/1/2')).toBeNull();
    expect(routeOf('/tournaments/%E0')).toBeNull();
  });
});

type S = { kind: string; n?: number };

/** A fake browser history: a list of addresses with a cursor; `back` answers with a pop. */
function setup(initialIndex = 0) {
  const stack: (string | null)[] = [];
  let cursor = initialIndex;
  let nav!: Navigator<S>;
  const host: HistoryHost = {
    initialIndex: () => initialIndex,
    push: (i, p) => { cursor = i; stack.length = i; stack[i] = p; },
    replace: (i, p) => { stack[i] = p; },
    back: () => { cursor--; nav.pop(cursor); },
    emitsPop: true,
  };
  const shown: S[] = [];
  const restored: number[] = [];
  nav = new Navigator<S>({
    host,
    initial: { kind: 'loading' },
    pathOf: (s) => (s.kind === 'loading' ? null : `/${s.kind}`),
    isTransient: (s) => s.kind === 'loading' || s.kind === 'game',
    onChange: (s) => shown.push(s),
    restore: (i) => { restored.push(i); return { kind: 'restored' }; },
  });
  /** The user presses the browser's back button. */
  const userBack = () => { cursor--; nav.pop(cursor); };
  const userForward = () => { cursor++; nav.pop(cursor); };
  return { nav, stack, shown, restored, userBack, userForward, cursor: () => cursor };
}

describe('navigator', () => {
  it('replaces the loading screen, then adds entries; back and forward walk them', () => {
    const t = setup();
    t.nav.navigate({ kind: 'home' });
    t.nav.navigate({ kind: 'offline' });
    t.nav.navigate({ kind: 'solo' });
    expect(t.stack).toEqual(['/home', '/offline', '/solo']);
    t.userBack();
    expect(t.nav.current.kind).toBe('offline');
    t.userBack();
    expect(t.nav.current.kind).toBe('home');
    t.userForward();
    expect(t.nav.current.kind).toBe('offline');
  });

  it('an in-app back arrow to the previous screen walks back instead of adding an entry', () => {
    const t = setup();
    t.nav.navigate({ kind: 'home' });
    t.nav.navigate({ kind: 'offline' });
    t.nav.navigate({ kind: 'home', n: 2 });
    expect(t.cursor()).toBe(0);
    expect(t.nav.current).toEqual({ kind: 'home', n: 2 });
    expect(t.nav.canGoBack).toBe(false);
  });

  it('the same screen with new data is changed in place', () => {
    const t = setup();
    t.nav.navigate({ kind: 'home' });
    t.nav.navigate({ kind: 'tour', n: 1 });
    t.nav.navigate({ kind: 'tour', n: 2 });
    expect(t.stack).toEqual(['/home', '/tour']);
    expect(t.nav.current).toEqual({ kind: 'tour', n: 2 });
  });

  it('a match leaves no entry behind: what follows it replaces it', () => {
    const t = setup();
    t.nav.navigate({ kind: 'home' });
    t.nav.navigate({ kind: 'setup' });
    t.nav.navigate({ kind: 'game' });
    t.nav.navigate({ kind: 'results' });
    expect(t.stack).toEqual(['/home', '/setup', '/results']);
  });

  it('a back guard keeps the screen and is called instead', () => {
    const t = setup();
    t.nav.navigate({ kind: 'home' });
    t.nav.navigate({ kind: 'game' });
    let asked = 0;
    const off = t.nav.guard(() => asked++);
    t.userBack();
    expect(asked).toBe(1);
    expect(t.nav.current.kind).toBe('game');
    expect(t.cursor()).toBe(1);
    expect(t.stack[1]).toBe('/game');
    off();
    t.userBack();
    expect(t.nav.current.kind).toBe('home');
  });

  it('the latest guard wins', () => {
    const t = setup();
    t.nav.navigate({ kind: 'room' });
    const calls: string[] = [];
    t.nav.guard(() => calls.push('room'));
    const off = t.nav.guard(() => calls.push('match'));
    expect(t.nav.backPress()).toBe(true);
    off();
    expect(t.nav.backPress()).toBe(true);
    expect(calls).toEqual(['match', 'room']);
  });

  it('entries from before a reload are rebuilt from the address', () => {
    const t = setup(3);
    t.nav.navigate({ kind: 'offline' });
    t.userBack();
    expect(t.restored).toEqual([2]);
    expect(t.nav.current.kind).toBe('restored');
  });

  it('back() leaves for the previous screen, or replaces with the fallback', () => {
    const t = setup();
    t.nav.navigate({ kind: 'home' });
    t.nav.navigate({ kind: 'friends' });
    t.nav.navigate({ kind: 'room' });
    t.nav.back({ kind: 'home' });
    expect(t.nav.current.kind).toBe('friends');
    const u = setup();
    u.nav.navigate({ kind: 'room' });
    u.nav.back({ kind: 'home' });
    expect(u.nav.current.kind).toBe('home');
    expect(u.stack).toEqual(['/home']);
  });

  it('Android: back press walks the list and lets the app close at the first screen', () => {
    const t = setup();
    t.nav.navigate({ kind: 'home' });
    t.nav.navigate({ kind: 'offline' });
    expect(t.nav.backPress()).toBe(true);
    expect(t.nav.current.kind).toBe('home');
    expect(t.nav.backPress()).toBe(false);
  });
});
