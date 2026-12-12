import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { BackHandler, Platform } from 'react-native';
import { memoryHost, Navigator, webHost, type NavigatorConfig } from './navigator';

export { pathOf, routeOf, ONLINE_ROUTES, type Route } from './routes';
export type { NavOptions } from './navigator';

const isWeb = Platform.OS === 'web' && typeof window !== 'undefined' && typeof history !== 'undefined';

/**
 * Creates the app's navigator once and wires it to the platform: the browser's popstate on the
 * web, the system back button on Android (phones and TV remotes). Returns the current screen.
 */
export function useNavigator<S>(cfg: Omit<NavigatorConfig<S>, 'host' | 'onChange'>): [S, Navigator<S>] {
  const cfgRef = useRef(cfg);
  cfgRef.current = cfg;
  const [screen, setScreen] = useState<S>(cfg.initial);
  const [nav] = useState(() => new Navigator<S>({
    host: isWeb ? webHost() : memoryHost(),
    initial: cfg.initial,
    pathOf: (s) => cfgRef.current.pathOf(s),
    isTransient: (s) => cfgRef.current.isTransient(s),
    restore: (i) => cfgRef.current.restore(i),
    onChange: setScreen,
  }));

  useEffect(() => {
    if (isWeb) {
      const onPop = (e: PopStateEvent) => nav.pop(typeof e.state?.lfo === 'number' ? e.state.lfo : null);
      window.addEventListener('popstate', onPop);
      return () => window.removeEventListener('popstate', onPop);
    }
    const sub = BackHandler.addEventListener('hardwareBackPress', () => nav.backPress());
    return () => sub.remove();
  }, [nav]);

  return [screen, nav];
}

const GuardCtx = createContext<Navigator<unknown> | null>(null);

export function NavProvider({ nav, children }: { nav: Navigator<any>; children: ReactNode }) {
  return <GuardCtx.Provider value={nav}>{children}</GuardCtx.Provider>;
}

/**
 * While `onBack` is set, the back button (browser, mouse, Android, TV remote) calls it instead of
 * leaving the screen. The innermost screen wins (a match inside a live room).
 */
export function useBackGuard(onBack: (() => void) | null | false | undefined): void {
  const nav = useContext(GuardCtx);
  const ref = useRef(onBack);
  ref.current = onBack;
  const active = !!onBack;
  useEffect(() => {
    if (!nav || !active) return;
    return nav.guard(() => { if (ref.current) ref.current(); });
  }, [nav, active]);
}
