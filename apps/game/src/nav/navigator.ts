/**
 * Screen history shared by every platform.
 *
 * - Web: each screen is a browser history entry (history API), so back/forward (also the mouse
 *   buttons), reloading and addresses work. The entry's state holds its position in our list.
 * - Android (phone and TV remote): the same list, walked back by the system back button.
 *
 * A screen can hold a "back guard" (a match in progress, a live room): the next back press
 * calls it instead of leaving, and the screen decides what to do (ask, leave cleanly...).
 */

export interface NavOptions {
  /** Replace the current entry instead of adding one. */
  replace?: boolean;
}

/** The platform side: the browser's history, or nothing on Android (the list is enough). */
export interface HistoryHost {
  /** Position of the current entry when the app starts (survives a page reload on the web). */
  initialIndex(): number;
  push(index: number, path: string | null): void;
  replace(index: number, path: string | null): void;
  /** Goes one entry back; on the web the browser answers with `pop`. */
  back(): void;
  /** Whether `back` is answered with a `pop` call (the browser's popstate event). */
  readonly emitsPop: boolean;
}

export interface NavigatorConfig<S> {
  host: HistoryHost;
  initial: S;
  /** Address of a screen; null keeps the current one. */
  pathOf: (s: S) => string | null;
  /** Screens that are left without a history entry behind them (a match, the loading screen). */
  isTransient: (s: S) => boolean;
  onChange: (s: S) => void;
  /** Screen of an entry this session doesn't know (after a page reload): built from the address. */
  restore: (index: number) => S;
}

export type BackGuard = () => void;

export class Navigator<S> {
  private entries: (S | undefined)[] = [];
  private index: number;
  private guards: { fn: BackGuard }[] = [];
  /** A pop we caused ourselves (going "up" to the previous entry): not a back press. */
  private ownPops = 0;

  constructor(private readonly cfg: NavigatorConfig<S>) {
    this.index = Math.max(0, cfg.host.initialIndex());
    this.entries[this.index] = cfg.initial;
    cfg.host.replace(this.index, cfg.pathOf(cfg.initial));
  }

  get current(): S {
    return this.entries[this.index]!;
  }

  /** Can the system back button stay inside the app? (Android: false lets the app close.) */
  get canGoBack(): boolean {
    return this.guards.length > 0 || this.index > 0;
  }

  /**
   * Opens a screen. Going to the screen right behind the current one (an in-app back arrow)
   * walks back instead of adding an entry, so the browser's buttons stay consistent.
   */
  navigate(next: S, opts: NavOptions = {}): void {
    const path = this.cfg.pathOf(next);
    const prev = this.index > 0 ? this.entries[this.index - 1] : undefined;
    if (!opts.replace && prev !== undefined && path !== null && this.cfg.pathOf(prev) === path) {
      this.entries[this.index - 1] = next;
      this.goTo(this.index - 1);
      if (this.cfg.host.emitsPop) this.ownPops++;
      this.cfg.host.back();
      return;
    }
    // Same address as now (the same screen with new data): changed in place.
    if (opts.replace || this.cfg.isTransient(this.current) || (path !== null && path === this.cfg.pathOf(this.current))) {
      this.entries[this.index] = next;
      this.cfg.host.replace(this.index, path);
      this.cfg.onChange(next);
      return;
    }
    this.index++;
    this.entries.length = this.index;
    this.entries[this.index] = next;
    this.cfg.host.push(this.index, path);
    this.cfg.onChange(next);
  }

  /**
   * Leaves the current screen for the one behind it, like the back button but without guards
   * (the screen itself is leaving). With nothing behind, `fallback` replaces it.
   */
  back(fallback: S): void {
    const prev = this.index > 0 ? this.entries[this.index - 1] : undefined;
    if (prev === undefined || this.cfg.isTransient(prev)) return this.navigate(fallback, { replace: true });
    this.goTo(this.index - 1);
    if (this.cfg.host.emitsPop) this.ownPops++;
    this.cfg.host.back();
  }

  /** Changes the current screen in place (e.g. a "saving…" flag), keeping its entry. */
  update(fn: (cur: S) => S): void {
    const next = fn(this.current);
    if (next === this.current) return;
    this.entries[this.index] = next;
    this.cfg.host.replace(this.index, this.cfg.pathOf(next));
    this.cfg.onChange(next);
  }

  /** Registers a back guard; the latest one wins. Returns the function that removes it. */
  guard(fn: BackGuard): () => void {
    const g = { fn };
    this.guards.push(g);
    return () => { this.guards = this.guards.filter((x) => x !== g); };
  }

  /** Web: the browser moved to another entry (back/forward buttons, or our own `back`). */
  pop(index: number | null): void {
    if (this.ownPops > 0) {
      this.ownPops--;
      return;
    }
    const guard = this.guards[this.guards.length - 1];
    if (guard) {
      // Put the entry back (the browser has already left it) and let the screen decide.
      this.cfg.host.push(this.index, this.cfg.pathOf(this.current));
      this.entries.length = this.index + 1;
      guard.fn();
      return;
    }
    const target = index ?? 0;
    const known = this.entries[target];
    if (known === undefined || this.cfg.isTransient(known)) {
      const s = this.cfg.restore(target);
      this.entries[target] = s;
      this.index = target;
      this.cfg.host.replace(target, this.cfg.pathOf(s));
      this.cfg.onChange(s);
      return;
    }
    this.goTo(target);
  }

  /** Android: the system back button. Returns false when the app should close. */
  backPress(): boolean {
    const guard = this.guards[this.guards.length - 1];
    if (guard) {
      guard.fn();
      return true;
    }
    if (this.index === 0) return false;
    const target = this.index - 1;
    if (this.entries[target] === undefined) this.entries[target] = this.cfg.restore(target);
    this.goTo(target);
    return true;
  }

  private goTo(target: number): void {
    this.index = target;
    this.cfg.onChange(this.entries[target]!);
  }
}

/** Browser history. */
export function webHost(): HistoryHost {
  const write = (method: 'pushState' | 'replaceState', index: number, path: string | null) => {
    // No address of its own: keep the current one (with its query string, read at startup).
    const url = path === null ? location.pathname + location.search : path;
    const base = method === 'replaceState' && history.state && typeof history.state === 'object' ? history.state : {};
    history[method]({ ...base, lfo: index }, '', url);
  };
  return {
    initialIndex: () => (typeof history.state?.lfo === 'number' ? history.state.lfo : 0),
    push: (i, p) => write('pushState', i, p),
    replace: (i, p) => write('replaceState', i, p),
    back: () => history.back(),
    emitsPop: true,
  };
}

/** Android and other platforms without an address bar: the list alone. */
export function memoryHost(): HistoryHost {
  return { initialIndex: () => 0, push: () => {}, replace: () => {}, back: () => {}, emitsPop: false };
}
