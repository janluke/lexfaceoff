import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Platform } from 'react-native';
import { ageOn, normalizeUsername } from '@lexfaceoff/game-core';
import { getMe, signOut as apiSignOut, type Me } from '../game/api';
import { serverUrl } from '../game/online';
import { AccountSheet, type SheetMode } from './AccountSheet';

/** Where to go back after the Google sign-in, which reloads the web page. */
const RESUME_KEY = 'lfo.resume';

interface AccountApi {
  /** undefined while loading, null when signed out. */
  me: Me | null | undefined;
  /** Signed in with a complete profile (birth date known): online features are open. */
  ready: boolean;
  /**
   * Runs `then` with an account, opening "Crea il tuo profilo" first if needed. If the player closes
   * the sheet nothing happens: they stay where they were. `resumeKey` names the destination so it
   * survives the page reload of the Google sign-in (read it back with `takeResume`).
   */
  requireAccount: (then: (me: Me) => void, resumeKey?: string) => void;
  /** Promise form of requireAccount: the account, or null if the player gave up. */
  ensureAccount: (resumeKey?: string) => Promise<Me | null>;
  refresh: () => Promise<Me | null>;
  signOut: () => Promise<void>;
  /** Destination saved before the Google sign-in, if the page just came back from it (read once). */
  takeResume: () => string | null;
}

const Ctx = createContext<AccountApi | null>(null);

/** Mirrors the server's profileComplete: a chosen username and a birth date. */
export const isComplete = (me: Me | null | undefined): me is Me => !!me && ageOn(me.birthDate) !== null && normalizeUsername(me.name) !== null;

export function AccountProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [sheet, setSheet] = useState<{ mode: SheetMode; resumeKey?: string } | null>(null);
  const waiting = useRef<((me: Me | null) => void)[]>([]);

  const refresh = useCallback(async () => {
    if (!serverUrl()) { setMe(null); return null; }
    try {
      const m = await getMe();
      setMe(m);
      return m;
    } catch {
      // Server unreachable: treat as signed out for now, the next request will retry.
      setMe((cur) => cur ?? null);
      return null;
    }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);

  // After a Google sign-in a profile without birth date asks for it straight away (once: if the
  // player closes it, the next online action asks again).
  const askedCompletion = useRef(false);
  useEffect(() => {
    if (me && !isComplete(me) && !askedCompletion.current) {
      askedCompletion.current = true;
      setSheet((cur) => cur ?? { mode: 'complete' });
    }
  }, [me]);

  const settle = (value: Me | null) => {
    const list = waiting.current;
    waiting.current = [];
    setSheet(null);
    list.forEach((f) => f(value));
  };

  const ensureAccount = useCallback(async (resumeKey?: string) => {
    const current = me === undefined ? await refresh() : me;
    if (isComplete(current)) return current;
    return new Promise<Me | null>((resolve) => {
      waiting.current.push(resolve);
      setSheet({ mode: current ? 'complete' : 'signup', resumeKey });
    });
  }, [me, refresh]);

  const requireAccount = useCallback((then: (me: Me) => void, resumeKey?: string) => {
    void ensureAccount(resumeKey).then((m) => { if (m) then(m); });
  }, [ensureAccount]);

  const signOut = useCallback(async () => {
    await apiSignOut();
    setMe(null);
  }, []);

  const takeResume = useCallback(() => {
    if (Platform.OS !== 'web' || typeof sessionStorage === 'undefined') return null;
    const v = sessionStorage.getItem(RESUME_KEY);
    sessionStorage.removeItem(RESUME_KEY);
    return v;
  }, []);

  const api = useMemo<AccountApi>(() => ({
    me, ready: isComplete(me), requireAccount, ensureAccount, refresh, signOut, takeResume,
  }), [me, requireAccount, ensureAccount, refresh, signOut, takeResume]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <AccountSheet visible={!!sheet} initialMode={sheet?.mode ?? 'signup'} me={me ?? null}
        beforeGoogle={() => { if (sheet?.resumeKey && typeof sessionStorage !== 'undefined') sessionStorage.setItem(RESUME_KEY, sheet.resumeKey); }}
        onDone={async () => {
          const m = await refresh();
          if (isComplete(m)) settle(m);
          else if (m) setSheet((cur) => (cur ? { ...cur, mode: 'complete' } : cur));
        }}
        onCancel={() => settle(null)} />
    </Ctx.Provider>
  );
}

export function useAccount(): AccountApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAccount outside AccountProvider');
  return v;
}
