import './i18n';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { Lexend_600SemiBold, Lexend_700Bold, Lexend_800ExtraBold } from '@expo-google-fonts/lexend';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold, Inter_700Bold, Inter_800ExtraBold } from '@expo-google-fonts/inter';
import { useTranslation } from 'react-i18next';
import { buildDeck, compareScores, decideMatch, playerScore, prefixDeck, type Curve, type MatchState } from '@lexfaceoff/game-core';
import { getQuizzes, quizzesByShortIds } from '@lexfaceoff/quiz-data';
import { useLocalMatch } from './game/useLocalMatch';
import { challengeFromMatch, challengeUrl, parseChallenge, type Challenge } from './game/challenge';
import { AsyncSearchScreen } from './screens/AsyncSearchScreen';
import { PlayersScreen } from './screens/PlayersScreen';
import { GameScreen } from './screens/GameScreen';
import { HomeScreen } from './screens/HomeScreen';
import { ResultsScreen } from './screens/ResultsScreen';
import { OnlineScreen, type SentInvite } from './screens/OnlineScreen';
import { FriendDuelScreen } from './screens/FriendDuelScreen';
import { InviteSheet } from './components/InviteSheet';
import { useLiveChannel, useLiveEvents } from './live/live';
import { NotificationCenter, useNotifications } from './notifications';
import type { AppNotification } from '@lexfaceoff/game-core';
import { serverUrl } from './game/online';
import {
  ApiError, closeInvite, createChallenge, createRoom, getChallenge, isAccountError, sendInvites, submitEntry,
  type ChallengeEntry, type Friend, type ServerChallenge,
} from './game/api';
import { FriendsScreen } from './screens/FriendsScreen';
import { OfflineScreen } from './screens/OfflineScreen';
import { OnlineMenuScreen } from './screens/OnlineMenuScreen';
import { SoloSetupScreen } from './screens/SoloSetupScreen';
import { HotseatSetupScreen } from './screens/HotseatSetupScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { ChallengeDetail, ChallengesScreen, challengeLink } from './screens/ChallengesScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { AccountProvider, useAccount } from './account/AccountContext';
import { AccountSettingsSection } from './account/AccountSettingsSection';
import { shortId } from '@lexfaceoff/quiz-data';
import { Body, Button, Notice, Screen, ScreenHeader } from './components/ui';
import { colors } from './theme';
import { prepareMic, setOfflineVoice } from './voice';
import { MatchesScreen } from './screens/MatchesScreen';
import { LiveSearchScreen } from './screens/LiveSearchScreen';
import { DuelResultScreen } from './screens/DuelResultScreen';
import { RandomOpponentSection } from './screens/RandomOpponentSection';
import { myDuels, playDuel, seekRandomDuel, startChallenge, startFriendDuel, submitDuel, type DuelStart, type Level } from './game/duels';
import { LocalTournamentsScreen } from './tournaments/LocalTournamentsScreen';
import { LocalTournamentScreen } from './tournaments/LocalTournamentScreen';
import { LocalTournamentFormScreen } from './tournaments/LocalTournamentFormScreen';
import { OnlineTournamentsScreen } from './tournaments/OnlineTournamentsScreen';
import { OrganizeTournamentScreen } from './tournaments/OrganizeTournamentScreen';
import { OnlineTournamentScreen } from './tournaments/OnlineTournamentScreen';
import { EditOnlineTournamentScreen } from './tournaments/EditOnlineTournamentScreen';
import { loadLocalTournament, saveLocalResult, type LocalTournament } from './tournaments/local';
import { getMatchToPlay, startLiveMatch, submitMatchEntry } from './game/tournamentsApi';
import { setSoundEnabled } from './sound';
import { NavProvider, ONLINE_ROUTES, pathOf, routeOf, useNavigator, type Route } from './nav';
import { addSeen, loadBests, loadSeen, loadSettings, saveBests, saveSettings, type Bests, type Settings } from './storage';

type Screen =
  | { kind: 'loading' }
  | { kind: 'home' }
  | { kind: 'offline' }
  | { kind: 'soloSetup' }
  | { kind: 'hotseatSetup' }
  | { kind: 'onlineMenu' }
  | { kind: 'settings' }
  | { kind: 'challengeIntro'; challenge: Challenge }
  | { kind: 'online'; code?: string; invite?: SentInvite; /** Live match of this online tournament: leaving goes back to it. */ tournamentId?: string }
  | { kind: 'friendDuel'; friend?: Friend }
  | { kind: 'challenges' }
  | { kind: 'challengeDetail'; id: string }
  | { kind: 'profile' }
  | { kind: 'friends'; code?: string }
  | { kind: 'matches' }
  | { kind: 'liveSearch' }
  | { kind: 'asyncSearch' }
  | { kind: 'players' }
  | { kind: 'duelResult'; id: string; saving: boolean; saveError?: string | null }
  | { kind: 'localTournaments' }
  | { kind: 'localTournament'; entry: LocalTournament }
  /** Address of a tournament on this device opened after a reload: loads it, then shows it. */
  | { kind: 'restoreLocalTournament'; id: string }
  /** New tournament on this device, or changes to `entry`. */
  | { kind: 'localTournamentForm'; entry?: LocalTournament }
  | { kind: 'onlineTournaments' }
  | { kind: 'organizeTournament' }
  | { kind: 'onlineTournament'; id: string }
  | { kind: 'editOnlineTournament'; id: string }
  | { kind: 'local'; game: LocalGameSpec }
  | { kind: 'results'; game: LocalGameSpec; state: MatchState; newBest: boolean; leaderboard?: ChallengeEntry[] | null | string; saved?: 'saving' | 'saved' | string };

/** A tournament match: on this device (split screen) or online (in differita, on fixed words). */
type TournamentMatchRef =
  | { kind: 'local'; entryId: string; matchId: string }
  | { kind: 'online'; tournamentId: string; matchId: string; quizIds: string[] };

interface LocalGameSpec {
  key: number;
  players: { id: string; name: string }[];
  seed: number;
  curve: Curve;
  challenge?: Challenge;
  /** Sfida salvata sul server. */
  server?: ServerChallenge;
  /** Duel in differita: fixed words, the result goes to the server and counts for the level. */
  duel?: DuelStart;
  seen?: ReadonlySet<string>;
  tournament?: TournamentMatchRef;
}

const newSeed = () => Math.floor(Math.random() * 2 ** 31);

/** Address of a screen (see nav/routes.ts); null keeps the current one. */
function screenPath(s: Screen): string | null {
  if (s.kind === 'local') return pathOf({ kind: 'match' });
  if (s.kind === 'localTournament') return pathOf({ kind: s.kind, id: s.entry.id });
  if (s.kind === 'restoreLocalTournament') return pathOf({ kind: 'localTournament', id: s.id });
  if (s.kind === 'localTournamentForm') return s.entry ? pathOf({ kind: 'editLocalTournament', id: s.entry.id }) : pathOf(s);
  return pathOf(s);
}

/** The screen for an address. A match or its results can't be rebuilt: back to the menu. */
function routeScreen(r: Route): Screen {
  switch (r.kind) {
    // Changes to a tournament on this device need it loaded: the tournament itself is shown.
    case 'localTournament': case 'editLocalTournament': return { kind: 'restoreLocalTournament', id: r.id };
    case 'duelResult': return { kind: 'duelResult', id: r.id, saving: false };
    case 'match': case 'results': return { kind: 'home' };
    default: return r;
  }
}

const isOnlineScreen = (s: Screen): s is OnlineScreenSpec => ONLINE_ROUTES.has(s.kind as Route['kind']);

export default function App() {
  return (
    <AccountProvider>
      <Main />
    </AccountProvider>
  );
}

/** Screens that talk to the server: entering one needs an account (no guests online). */
type OnlineScreenSpec = Extract<Screen, { kind: 'onlineMenu' | 'online' | 'challenges' | 'challengeDetail' | 'friends' | 'friendDuel' | 'onlineTournaments' | 'organizeTournament' | 'onlineTournament' | 'matches' }>;

function Main() {
  const { t } = useTranslation();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [bests, setBests] = useState<Bests>({});
  const account = useAccount();
  const { requireAccount, takeResume } = account;
  const accountRef = useRef(account);
  accountRef.current = account;
  // Screen history: browser back/forward and addresses on the web, the back button on Android.
  const [screen, nav] = useNavigator<Screen>({
    initial: { kind: 'loading' },
    pathOf: screenPath,
    // Never re-entered from history: a match, a live room (rejoining it by mistake would be
    // confusing; its address still works after a reload) and the loading screen.
    isTransient: (s) => s.kind === 'local' || s.kind === 'online' || s.kind === 'loading',
    restore: () => {
      // An entry from before a page reload: rebuild it from the address.
      const target = routeScreen(routeOf(location.pathname) ?? { kind: 'home' });
      if (!isOnlineScreen(target) || accountRef.current.ready) return target;
      const placeholder: Screen = { kind: 'home' };
      accountRef.current.requireAccount(() => nav.update((cur) => (cur === placeholder ? target : cur)));
      return placeholder;
    },
  });
  /** Opens a screen (a new history entry); the function form changes the current one in place. */
  const setScreen = useCallback((next: Screen | ((cur: Screen) => Screen)) => {
    if (typeof next === 'function') nav.update(next);
    else nav.navigate(next);
  }, [nav]);
  // Online sections ask for the account first; closing the sheet leaves the player where they were.
  const goOnline = useCallback((target: OnlineScreenSpec) => {
    requireAccount(() => setScreen(target), JSON.stringify(target));
  }, [requireAccount]);
  // Fonts are bundled with the app; if loading fails we still render with system fonts.
  const [fontsLoaded, fontError] = useFonts({
    Lexend_600SemiBold, Lexend_700Bold, Lexend_800ExtraBold, Inter_400Regular, Inter_500Medium, Inter_600SemiBold,
    Inter_700Bold, Inter_800ExtraBold,
  });

  useEffect(() => {
    void (async () => {
      setSettings(await loadSettings());
      setBests(await loadBests());
      const search = Platform.OS === 'web' && typeof location !== 'undefined' ? location.search : '';
      const ch = parseChallenge(search);
      // Invite links: English parameters; the Italian ones of older links still work.
      const q = new URLSearchParams(search);
      const room = q.get('room') ?? q.get('stanza');
      const sfida = q.get('challenge') ?? q.get('sfida');
      const amico = q.get('friend') ?? q.get('amico');
      // Invite links open an online screen: the menu stays underneath, so closing the account sheet
      // lands on the menu. After a Google sign-in the page reloads and resumes the saved destination.
      const resume = takeResume();
      let target: OnlineScreenSpec | null = null;
      if (resume) {
        try { target = JSON.parse(resume) as OnlineScreenSpec; } catch { target = null; }
      }
      if (!target && amico && serverUrl()) target = { kind: 'friends', code: amico.toUpperCase() };
      else if (!target && sfida && serverUrl()) target = { kind: 'challengeDetail', id: sfida };
      else if (!target && room && serverUrl()) target = { kind: 'online', code: room.toUpperCase() };
      // Otherwise the address itself (a reload, a bookmark): that screen, without the menu underneath.
      const fromPath = !target && !ch && Platform.OS === 'web' && typeof location !== 'undefined'
        ? routeScreen(routeOf(location.pathname) ?? { kind: 'home' }) : null;
      if (ch && !target) setScreen({ kind: 'challengeIntro', challenge: ch });
      else if (fromPath && !isOnlineScreen(fromPath)) setScreen(fromPath);
      else setScreen({ kind: 'home' });
      if (target) goOnline(target);
      else if (fromPath && isOnlineScreen(fromPath) && serverUrl()) {
        const home = nav.current;
        requireAccount(() => nav.update((cur) => (cur === home ? fromPath : cur)), JSON.stringify(fromPath));
      }
    })();
  }, []); // runs once at startup

  // Live channel (friends' presence, real-time invites): opens when there is an account session.
  useLiveChannel(!!serverUrl() && account.ready);

  // Notifications need a complete account; polling pauses during a match and keeps the list.
  const notifications = useNotifications(!!serverUrl() && account.ready, { paused: screen.kind === 'local' });
  // Any live event (invite, friend request, presence change...) may change the bell: refresh at once.
  const refreshNotifications = notifications.refresh;
  useLiveEvents((e) => { if (e.t !== 'presence' && e.t !== 'presence-all') void refreshNotifications(); });

  const openNotification = useCallback((n: AppNotification) => {
    const inviteId = Number(n.id.replace('invite:', ''));
    if (n.kind === 'duel-invite') {
      void closeInvite(inviteId, 'accept').catch(() => {});
      goOnline({ kind: 'online', code: n.ref });
    } else if (n.kind === 'challenge-invite') goOnline({ kind: 'challengeDetail', id: n.ref });
    else if (n.kind === 'match-turn' || n.kind === 'duel-challenge') goOnline({ kind: 'matches' });
    else if (n.kind === 'tournament-invite' || n.kind === 'tournament-turn') goOnline({ kind: 'onlineTournament', id: n.ref });
  }, [goOnline]);

  // Sound effects follow the setting everywhere (buttons, match, notifications).
  useEffect(() => { setSoundEnabled(settings?.sound ?? true); }, [settings?.sound]);
  useEffect(() => { setOfflineVoice(settings?.offlineVoice ?? false); }, [settings?.offlineVoice]);

  const updateSettings = useCallback((s: Settings) => {
    setSettings(s);
    void saveSettings(s);
  }, []);

  // Il permesso del microfono va chiesto prima che la partita (e il timer) parta.
  const readyMic = useCallback(async () => {
    if (settings?.voice) await prepareMic();
  }, [settings?.voice]);

  const startSolo = useCallback(async (challenge?: Challenge) => {
    if (!settings) return;
    await readyMic();
    const seen = challenge ? undefined : new Set(await loadSeen());
    setScreen({
      kind: 'local',
      game: {
        key: Date.now(),
        players: [{ id: 'p0', name: settings.names[0] || t('players.you') }],
        seed: challenge?.seed ?? newSeed(),
        curve: challenge?.curve ?? settings.curve,
        challenge,
        seen,
      },
    });
  }, [settings, t, readyMic]);

  const startServerChallenge = useCallback(async (c: ServerChallenge) => {
    if (!settings) return;
    await readyMic();
    setScreen({
      kind: 'local',
      game: { key: Date.now(), players: [{ id: 'p0', name: settings.names[0] || t('players.you') }], seed: c.seed, curve: c.curve, server: c },
    });
  }, [settings, t, readyMic]);

  const startHotseat = useCallback(async () => {
    if (!settings) return;
    await readyMic();
    setScreen({
      kind: 'local',
      game: {
        key: Date.now(),
        players: [
          { id: 'p0', name: settings.names[0] || t('players.p1') },
          { id: 'p1', name: settings.names[1] || t('players.p2') },
        ],
        seed: newSeed(),
        curve: settings.curve,
      },
    });
  }, [settings, t, readyMic]);

  // ---- Gioca online: level, random opponent, duels in differita ----
  const [level, setLevel] = useState<Level | null>(null);
  const [toPlay, setToPlay] = useState(0);
  const [seeking, setSeeking] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [startingDuel, setStartingDuel] = useState(false);
  useEffect(() => {
    if (screen.kind !== 'onlineMenu' || !serverUrl()) return;
    setOnlineError(null);
    myDuels().then((d) => { setLevel(d.rating); setToPlay(d.toPlay.length); setSeeking(!!d.seeking); }, () => {});
  }, [screen.kind]);

  const playDuelGame = useCallback(async (start: DuelStart) => {
    if (!settings) return;
    await readyMic();
    setScreen({
      kind: 'local',
      game: { key: Date.now(), players: [{ id: 'p0', name: account.me?.name || t('players.you') }], seed: newSeed(), curve: start.curve, duel: start },
    });
  }, [settings, t, readyMic, account.me?.name]);

  /** Starts a duel in differita (random or with a friend) and goes straight to the game. */
  const startDuel = useCallback(async (get: () => Promise<DuelStart>) => {
    setStartingDuel(true);
    setOnlineError(null);
    try {
      await playDuelGame(await get());
    } catch (e) {
      if (isAccountError(e)) return requireAccount(() => setScreen({ kind: 'onlineMenu' }), JSON.stringify({ kind: 'onlineMenu' }));
      const code = e instanceof ApiError ? e.code : '';
      setOnlineError(t('duels.startError'));
      setScreen((cur) => (cur.kind === 'local' ? cur : { kind: 'onlineMenu' }));
    } finally {
      setStartingDuel(false);
    }
  }, [playDuelGame, requireAccount, t]);

  /**
   * "Avversario casuale, in differita": joins the queue and opens Partite, where the duel shows up
   * (with opponent and stakes) as soon as someone is paired; nobody plays before that.
   */
  const seekRandom = useCallback(async () => {
    setStartingDuel(true);
    setOnlineError(null);
    try {
      await seekRandomDuel(settings?.asyncRange ?? null);
      setScreen({ kind: 'matches' });
    } catch (e) {
      if (isAccountError(e)) return requireAccount(() => setScreen({ kind: 'onlineMenu' }), JSON.stringify({ kind: 'onlineMenu' }));
      setOnlineError(t('duels.startError'));
      setScreen({ kind: 'onlineMenu' });
    } finally {
      setStartingDuel(false);
    }
  }, [requireAccount, t, settings?.asyncRange]);

  const finished = useCallback(async (game: LocalGameSpec, state: MatchState) => {
    if (game.duel) {
      const id = game.duel.id;
      const words = state.players[0]!.results.map((r) => ({ q: shortId(r.quizId), outcome: r.outcome, ms: r.ms }));
      setTimeout(() => setScreen({ kind: 'duelResult', id, saving: true }), 900);
      // Time left on the clock means the player quit: the duel records the abandonment.
      const abandoned = state.players[0]!.remainingMs > 0;
      const saveError = await submitDuel(id, words, abandoned).then(() => null, (e: Error) => e.message);
      setTimeout(() => setScreen((cur) => (cur.kind === 'duelResult' && cur.id === id ? { ...cur, saving: false, saveError } : cur)), 950);
      return;
    }
    let newBest = false;
    // Tournament matches use their own words: they don't set records or mark words as seen.
    if (state.players.length === 1 && !game.tournament) {
      const score = playerScore(state.players[0]!);
      const prev = bests[game.curve];
      if (score.solved > 0 && (!prev || compareScores(score, prev) > 0)) {
        newBest = true;
        const next = { ...bests, [game.curve]: score };
        setBests(next);
        void saveBests(next);
      }
      void addSeen(state.players[0]!.results.map((r) => r.quizId));
    }
    const tm = game.tournament;
    if (tm?.kind === 'local') {
      // Saved straight away, so the tournament can be resumed even if the app closes now.
      const entry = await loadLocalTournament(tm.entryId);
      if (entry) {
        const [a, b] = state.players;
        const sa = playerScore(a!);
        const sb = playerScore(b!);
        const winner = state.winner === null ? null : state.players[state.winner]!.id;
        await saveLocalResult(entry, tm.matchId, winner
          ? { winner, a: sa, b: sb }
          : decideMatch(entry.t, { a: a!.id, b: b!.id }, sa, sb));
      }
    }
    // Lascia vedere l'ultima parola un attimo prima dei risultati.
    setTimeout(() => setScreen({
      kind: 'results', game, state, newBest, leaderboard: game.server ? null : undefined, saved: tm?.kind === 'online' ? 'saving' : undefined,
    }), 900);
    if (tm?.kind === 'online') {
      const words = state.players[0]!.results.map((r) => ({ q: shortId(r.quizId), outcome: r.outcome, ms: r.ms }));
      submitMatchEntry(tm.tournamentId, tm.matchId, words)
        .then(() => 'saved' as const, (e: Error) => e.message)
        .then((saved) => setTimeout(() => setScreen((cur) => (cur.kind === 'results' && cur.game === game ? { ...cur, saved } : cur)), 950));
    }
    if (game.server) {
      const id = game.server.id;
      const words = state.players[0]!.results.map((r) => ({ q: shortId(r.quizId), outcome: r.outcome, ms: r.ms }));
      submitEntry(id, words)
        .then(() => getChallenge(id))
        .then((c) => c.entries, (e: Error) => e.message)
        .then((leaderboard) => setTimeout(() => setScreen((cur) => (cur.kind === 'results' && cur.game === game ? { ...cur, leaderboard } : cur)), 950));
    }
  }, [bests, settings]);

  const startLocalTournamentMatch = useCallback(async (entry: LocalTournament, m: { id: string; a: { id: string; name: string }; b: { id: string; name: string } }) => {
    await readyMic();
    setScreen({
      kind: 'local',
      game: {
        key: Date.now(), players: [m.a, m.b], seed: newSeed(), curve: 'progressiva',
        tournament: { kind: 'local', entryId: entry.id, matchId: m.id },
      },
    });
  }, [readyMic]);

  const startOnlineTournamentMatch = useCallback(async (tournamentId: string, matchId: string) => {
    if (!settings) return;
    const m = await getMatchToPlay(tournamentId, matchId);
    await readyMic();
    setScreen({
      kind: 'local',
      game: {
        key: Date.now(), players: [{ id: 'p0', name: settings.names[0] || t('players.you') }], seed: m.seed, curve: 'progressiva',
        tournament: { kind: 'online', tournamentId, matchId, quizIds: m.quizIds },
      },
    });
  }, [settings, t, readyMic]);

  /** Back to the tournament a match belongs to (after the results or when leaving before it starts). */
  const backToTournament = useCallback(async (tm: TournamentMatchRef) => {
    if (tm.kind === 'online') return setScreen({ kind: 'onlineTournament', id: tm.tournamentId });
    const entry = await loadLocalTournament(tm.entryId);
    setScreen(entry ? { kind: 'localTournament', entry } : { kind: 'localTournaments' });
  }, []);

  const goHome = useCallback(() => setScreen({ kind: 'home' }), [setScreen]);

  let body: React.ReactNode = null;
  if (screen.kind === 'loading' || !settings || !(fontsLoaded || fontError)) body = null;
  else if (screen.kind === 'home') {
    body = (
      <HomeScreen me={account.me ?? null} onlineAvailable={!!serverUrl()} friendsBadge={notifications.counts.friends}
        bell={account.ready ? <NotificationCenter notifications={notifications} onOpen={openNotification} /> : undefined}
        badges={notifications.counts}
        onOffline={() => setScreen({ kind: 'offline' })} onOnline={() => goOnline({ kind: 'onlineMenu' })}
        onTournaments={() => goOnline({ kind: 'onlineTournaments' })}
        onProfile={() => setScreen({ kind: 'profile' })}
        onFriends={() => goOnline({ kind: 'friends' })} onSettings={() => setScreen({ kind: 'settings' })} />
    );
  } else if (screen.kind === 'offline') {
    body = <OfflineScreen curve={settings.curve} bests={bests} onSolo={() => setScreen({ kind: 'soloSetup' })}
      onTwoPlayers={() => setScreen({ kind: 'hotseatSetup' })} onTournament={() => setScreen({ kind: 'localTournaments' })} onBack={goHome} />;
  } else if (screen.kind === 'localTournaments') {
    body = <LocalTournamentsScreen onBack={() => setScreen({ kind: 'offline' })}
      onOpen={(entry) => setScreen({ kind: 'localTournament', entry })} onNew={() => setScreen({ kind: 'localTournamentForm' })} />;
  } else if (screen.kind === 'restoreLocalTournament') {
    body = <RestoreLocalTournament id={screen.id} onLoaded={(entry) => setScreen((cur) => (cur === screen
      ? (entry ? { kind: 'localTournament', entry } : { kind: 'localTournaments' }) : cur))} />;
  } else if (screen.kind === 'localTournamentForm') {
    const editing = screen.entry;
    body = <LocalTournamentFormScreen entry={editing} initialNames={settings.names}
      onBack={() => setScreen(editing ? { kind: 'localTournament', entry: editing } : { kind: 'localTournaments' })}
      onDone={(entry) => setScreen({ kind: 'localTournament', entry })} />;
  } else if (screen.kind === 'localTournament') {
    body = <LocalTournamentScreen entry={screen.entry} onChange={(entry) => setScreen({ kind: 'localTournament', entry })}
      onEdit={(entry) => setScreen({ kind: 'localTournamentForm', entry })}
      onPlay={(entry, m) => void startLocalTournamentMatch(entry, m)} onBack={() => setScreen({ kind: 'localTournaments' })} onMenu={goHome} />;
  } else if (screen.kind === 'onlineTournaments') {
    body = <OnlineTournamentsScreen onBack={goHome} onOrganize={() => setScreen({ kind: 'organizeTournament' })}
      onOpen={(id) => setScreen({ kind: 'onlineTournament', id })} onAccount={() => goOnline({ kind: 'onlineTournaments' })} />;
  } else if (screen.kind === 'organizeTournament') {
    body = <OrganizeTournamentScreen onBack={() => setScreen({ kind: 'onlineTournaments' })}
      onCreated={(id) => setScreen({ kind: 'onlineTournament', id })} />;
  } else if (screen.kind === 'editOnlineTournament') {
    const back = () => setScreen({ kind: 'onlineTournament', id: screen.id });
    body = <EditOnlineTournamentScreen id={screen.id} onBack={back} onSaved={back} />;
  } else if (screen.kind === 'onlineTournament') {
    body = <OnlineTournamentScreen id={screen.id} onBack={() => setScreen({ kind: 'onlineTournaments' })}
      onEdit={(id) => setScreen({ kind: 'editOnlineTournament', id })}
      onPlay={(tid, mid) => startOnlineTournamentMatch(tid, mid)}
      onLive={async (tid, mid) => {
        const r = await startLiveMatch(tid, mid);
        setScreen({
          kind: 'online', code: r.code, tournamentId: tid,
          invite: r.inviteId ? { id: r.inviteId, friend: r.opponent } : undefined,
        });
      }} />;
  } else if (screen.kind === 'soloSetup') {
    body = <SoloSetupScreen settings={settings} bests={bests} onSettings={updateSettings} onPlay={() => void startSolo()}
      onBack={() => setScreen({ kind: 'offline' })} />;
  } else if (screen.kind === 'hotseatSetup') {
    body = <HotseatSetupScreen settings={settings} onSettings={updateSettings} onPlay={() => void startHotseat()}
      onBack={() => setScreen({ kind: 'offline' })} />;
  } else if (screen.kind === 'onlineMenu') {
    body = <OnlineMenuScreen toPlay={toPlay} onPlayers={() => setScreen({ kind: 'players' })} onFriendDuel={() => setScreen({ kind: 'friendDuel' })} onMatches={() => setScreen({ kind: 'matches' })}
      onRoomCode={() => setScreen({ kind: 'online' })} onBack={goHome}
      extra={<>
        <RandomOpponentSection name={account.me?.name ?? ''} level={level} busy={startingDuel} seeking={seeking}
          onAsync={() => setScreen({ kind: seeking ? 'matches' : 'asyncSearch' })} onLive={() => setScreen({ kind: 'liveSearch' })} />
        {onlineError && <Notice tone="error">{onlineError}</Notice>}
      </>} />;
  } else if (screen.kind === 'matches') {
    body = <MatchesScreen onPlay={(d) => void startDuel(() => playDuel(d.id))} onOpen={(d) => setScreen({ kind: 'duelResult', id: d.id, saving: false })}
      onChallenges={() => setScreen({ kind: 'challenges' })} onBack={() => setScreen({ kind: 'onlineMenu' })} />;
  } else if (screen.kind === 'players') {
    body = (
      <PlayersScreen
        onAsync={async (p) => { await startChallenge(p.id); setScreen({ kind: 'matches' }); }}
        onLive={async (p) => {
          // Same as a live duel with a friend: a room, the live invite, the waiting room (no video unless friends).
          const code = await createRoom(settings.curve);
          const r = await sendInvites([p.id], 'duel', code);
          const id = r.invites[0]?.id;
          setScreen({ kind: 'online', code, invite: id ? { id, friend: { id: p.id, name: p.name } } : undefined });
        }}
        onBack={() => setScreen({ kind: 'onlineMenu' })} />
    );
  } else if (screen.kind === 'asyncSearch') {
    body = <AsyncSearchScreen name={account.me?.name ?? ''} level={level} range={settings.asyncRange} busy={startingDuel}
      onRange={(asyncRange) => updateSettings({ ...settings, asyncRange })} onSearch={() => void seekRandom()}
      onBack={() => setScreen({ kind: 'onlineMenu' })} />;
  } else if (screen.kind === 'liveSearch') {
    body = <LiveSearchScreen name={account.me?.name ?? ''} rating={level?.rating ?? null} onRoom={(code) => setScreen({ kind: 'online', code })}
      onBack={() => setScreen({ kind: 'onlineMenu' })} />;
  } else if (screen.kind === 'duelResult') {
    body = <DuelResultScreen id={screen.id} name={account.me?.name || t('players.you')} saving={screen.saving} saveError={screen.saveError}
      onAgain={(d) => (d.kind === 'friend' && d.opponent ? void startDuel(() => startFriendDuel(d.opponent!.id))
        : d.kind === 'challenge' && d.opponent ? void startChallenge(d.opponent.id).then(() => setScreen({ kind: 'matches' }), () => setScreen({ kind: 'matches' }))
          : setScreen({ kind: 'asyncSearch' }))}
      onMatches={() => setScreen({ kind: 'matches' })} onHome={goHome} />;
  } else if (screen.kind === 'settings') {
    body = <SettingsScreen settings={settings} onSettings={updateSettings} account={serverUrl() ? <AccountSettingsSection /> : undefined} onBack={goHome} />;
  } else if (screen.kind === 'challengeIntro') {
    const c = screen.challenge;
    body = (
      <Screen footer={<Button variant="primary" size="lg" label={t('challenge.accept')} onPress={() => void startSolo(c)} />}>
        <ScreenHeader title={t('challenge.title', { name: c.name })} onBack={goHome} />
        <Body>{t('challenge.text', { name: c.name, solved: c.score.solved })}</Body>
      </Screen>
    );
  } else if (screen.kind === 'challenges') {
    body = <ChallengesScreen curve={settings.curve} onOpen={(id) => setScreen({ kind: 'challengeDetail', id })} onPlay={startServerChallenge} onBack={goHome} />;
  } else if (screen.kind === 'challengeDetail') {
    body = <ChallengeDetail id={screen.id} onPlay={startServerChallenge} onBack={() => setScreen({ kind: 'challenges' })} />;
  } else if (screen.kind === 'friends') {
    body = <FriendsScreen initialCode={screen.code} onChallenge={(f) => setScreen({ kind: 'friendDuel', friend: f })} onBack={goHome} />;
  } else if (screen.kind === 'friendDuel') {
    // In differita: same words, each plays when they want, counts for the level.
    const challengeFriend = (f: Friend) => startDuel(() => startFriendDuel(f.id));
    // In diretta: a room, the live invite, then the waiting room.
    const liveDuel = async (f: Friend) => {
      const code = await createRoom(settings.curve);
      const r = await sendInvites([f.id], 'duel', code);
      const id = r.invites[0]?.id;
      setScreen({ kind: 'online', code, invite: id ? { id, friend: { id: f.id, name: f.name } } : undefined });
    };
    body = (
      <FriendDuelScreen initialFriend={screen.friend} onLive={liveDuel} onAsync={challengeFriend}
        onFriends={() => setScreen({ kind: 'friends' })}
        onBack={() => setScreen(screen.friend ? { kind: 'friends' } : { kind: 'onlineMenu' })} />
    );
  } else if (screen.kind === 'profile') {
    body = <ProfileScreen bests={bests} onBack={goHome} />;
  } else if (screen.kind === 'online') {
    body = (
      <OnlineScreen key={screen.code ?? 'new'} name={account.me?.name ?? ''} curve={settings.curve} voice={settings.voice}
        initialCode={screen.code} invite={screen.invite}
        onExit={screen.tournamentId ? () => setScreen({ kind: 'onlineTournament', id: screen.tournamentId! }) : goHome} />
    );
  } else if (screen.kind === 'local') {
    const tm = screen.game.tournament;
    body = <LocalGame key={screen.game.key} game={screen.game} voice={settings.voice} onFinished={finished}
      onQuit={tm ? () => void backToTournament(tm) : goHome} />;
  } else if (screen.kind === 'results') {
    const { game, state } = screen;
    const solo = state.players.length === 1;
    body = (
      <ResultsScreen state={state} newBest={screen.newBest}
        opponent={game.challenge && { name: game.challenge.name, score: game.challenge.score }}
        shareUrl={game.tournament ? undefined : game.server ? challengeLink(game.server.id)
          : solo && state.players[0]!.results.length
            ? challengeUrl({ ...challengeFromMatch(state, game.curve), name: settings.names[0] || t('share.someone') }) : undefined}
        leaderboard={screen.leaderboard}
        footer={screen.saved && screen.saved !== 'saved'
          ? <Notice tone={screen.saved === 'saving' ? 'info' : 'error'}>{screen.saved === 'saving' ? t('tournaments.saving') : t('tournaments.saveError')}</Notice>
          : undefined}
        againLabel={game.tournament ? t('tournaments.continue') : undefined}
        onAgain={game.tournament ? () => void backToTournament(game.tournament!)
          : game.server ? undefined : () => void (solo ? startSolo() : startHotseat())} onHome={goHome} />
    );
  }

  return (
    <SafeAreaProvider>
      <NavProvider nav={nav}>
      <SafeAreaView style={styles.root}>
        <StatusBar style="light" />
        {body}
        {!!serverUrl() && (
          <InviteSheet suppressed={screen.kind === 'local' || screen.kind === 'online'}
            onAccept={(i) => setScreen({ kind: 'online', code: i.ref })} />
        )}
      </SafeAreaView>
      </NavProvider>
    </SafeAreaProvider>
  );
}

function RestoreLocalTournament({ id, onLoaded }: { id: string; onLoaded: (entry: LocalTournament | null) => void }) {
  useEffect(() => {
    let live = true;
    loadLocalTournament(id).then((e) => { if (live) onLoaded(e); }, () => { if (live) onLoaded(null); });
    return () => { live = false; };
  }, [id]); // onLoaded changes every render; the id decides what to load
  return null;
}

function LocalGame({ game, voice, onFinished, onQuit }: {
  game: LocalGameSpec;
  voice: boolean;
  onFinished: (g: LocalGameSpec, s: MatchState) => void;
  onQuit: () => void;
}) {
  const { t } = useTranslation();
  const deck = useMemo(() => {
    const rest = buildDeck(getQuizzes('it'), game.seed, game.curve, game.seen);
    const fixed = game.duel?.quizIds ?? game.server?.quizIds ?? game.challenge?.ids ?? (game.tournament?.kind === 'online' ? game.tournament.quizIds : undefined);
    return fixed ? prefixDeck(quizzesByShortIds(fixed), rest) : rest;
  }, [game]);
  const ctl = useLocalMatch({ players: game.players, seed: game.seed, deck });
  const opp = game.duel?.opponent;
  const label = game.duel ? (opp ? (typeof opp.solved === 'number' ? t('duels.vsOpponent', { name: opp.name, count: opp.solved }) : t('duels.vsFriend', { name: opp.name })) : t('duels.vsRandom'))
    : game.challenge ? t('results.vs', { a: game.players[0]!.name, b: game.challenge.name })
    : game.server ? t('challenge.title', { name: game.server.creator.name })
      : game.players.length === 1 ? t(`home.curve.${game.curve}`) : undefined;
  return (
    // A duel in differita has already handed out its words: leaving, even during the countdown, is an abandonment.
    <GameScreen ctl={{ ...ctl, quit: () => (ctl.state.phase === 'countdown' && !game.duel ? onQuit() : ctl.quit()) }} voice={voice}
      onFinished={(s) => onFinished(game, s as MatchState)} label={label} />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
});
