import './i18n';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { Lexend_600SemiBold, Lexend_700Bold, Lexend_800ExtraBold } from '@expo-google-fonts/lexend';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { useTranslation } from 'react-i18next';
import { buildDeck, compareScores, playerScore, prefixDeck, type Curve, type MatchState } from '@lexfaceoff/game-core';
import { getQuizzes, quizzesByShortIds } from '@lexfaceoff/quiz-data';
import { useLocalMatch } from './game/useLocalMatch';
import { challengeFromMatch, challengeUrl, parseChallenge, type Challenge } from './game/challenge';
import { GameScreen } from './screens/GameScreen';
import { HomeScreen } from './screens/HomeScreen';
import { ResultsScreen } from './screens/ResultsScreen';
import { OnlineScreen } from './screens/OnlineScreen';
import { serverUrl } from './game/online';
import {
  ApiError, createChallenge, friendsOverview, isAccountError, getChallenge, markInviteSeen, sendInvites, submitEntry,
  type ChallengeEntry, type Friend, type Invite, type ServerChallenge,
} from './game/api';
import { createRoom } from './game/online';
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
import { prepareMic } from './voice';
import { MatchesScreen } from './screens/MatchesScreen';
import { LiveSearchScreen } from './screens/LiveSearchScreen';
import { DuelResultScreen } from './screens/DuelResultScreen';
import { RandomOpponentSection } from './screens/RandomOpponentSection';
import { myDuels, playDuel, startFriendDuel, startRandomDuel, submitDuel, type DuelStart, type Level } from './game/duels';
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
  | { kind: 'online'; code?: string }
  | { kind: 'challenges' }
  | { kind: 'challengeDetail'; id: string }
  | { kind: 'profile' }
  | { kind: 'friends'; code?: string }
  | { kind: 'matches' }
  | { kind: 'liveSearch' }
  | { kind: 'duelResult'; id: string; saving: boolean; saveError?: string | null }
  | { kind: 'local'; game: LocalGameSpec }
  | { kind: 'results'; game: LocalGameSpec; state: MatchState; newBest: boolean; leaderboard?: ChallengeEntry[] | null | string };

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
}

const newSeed = () => Math.floor(Math.random() * 2 ** 31);

export default function App() {
  return (
    <AccountProvider>
      <Main />
    </AccountProvider>
  );
}

/** Screens that talk to the server: entering one needs an account (no guests online). */
type OnlineScreenSpec = Extract<Screen, { kind: 'onlineMenu' | 'online' | 'challenges' | 'challengeDetail' | 'friends' | 'matches' }>;

function Main() {
  const { t } = useTranslation();
  const [screen, setScreen] = useState<Screen>({ kind: 'loading' });
  const [settings, setSettings] = useState<Settings | null>(null);
  const [bests, setBests] = useState<Bests>({});
  const account = useAccount();
  const { requireAccount, takeResume } = account;
  // Online sections ask for the account first; closing the sheet leaves the player where they were.
  const goOnline = useCallback((target: OnlineScreenSpec) => {
    requireAccount(() => setScreen(target), JSON.stringify(target));
  }, [requireAccount]);
  // Fonts are bundled with the app; if loading fails we still render with system fonts.
  const [fontsLoaded, fontError] = useFonts({
    Lexend_600SemiBold, Lexend_700Bold, Lexend_800ExtraBold, Inter_400Regular, Inter_500Medium, Inter_600SemiBold,
  });

  useEffect(() => {
    void (async () => {
      setSettings(await loadSettings());
      setBests(await loadBests());
      const search = Platform.OS === 'web' && typeof location !== 'undefined' ? location.search : '';
      const ch = parseChallenge(search);
      const room = new URLSearchParams(search).get('stanza');
      const sfida = new URLSearchParams(search).get('sfida');
      const amico = new URLSearchParams(search).get('amico');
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
      if (ch && !target) setScreen({ kind: 'challengeIntro', challenge: ch });
      else setScreen({ kind: 'home' });
      if (target) goOnline(target);
    })();
  }, []); // runs once at startup

  // Richieste e inviti degli amici in attesa (badge sul menu), solo se c'è già una sessione.
  const [pending, setPending] = useState(0);
  useEffect(() => {
    if (screen.kind !== 'home' || !serverUrl() || !account.ready) { setPending(0); return; }
    const check = () => friendsOverview()
      .then((o) => setPending(o.incoming.length + o.invites.length))
      .catch(() => {});
    check();
    const id = setInterval(check, 15_000);
    return () => clearInterval(id);
  }, [screen.kind, account.ready]);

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
  const [onlineError, setOnlineError] = useState<string | null>(null);
  const [startingDuel, setStartingDuel] = useState(false);
  useEffect(() => {
    if (screen.kind !== 'onlineMenu' || !serverUrl()) return;
    setOnlineError(null);
    myDuels().then((d) => { setLevel(d.rating); setToPlay(d.toPlay.length); }, () => {});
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
      setOnlineError(code === 'too-many-waiting' ? t('duels.tooMany') : t('duels.startError'));
      setScreen((cur) => (cur.kind === 'local' ? cur : { kind: 'onlineMenu' }));
    } finally {
      setStartingDuel(false);
    }
  }, [playDuelGame, requireAccount, t]);

  const finished = useCallback(async (game: LocalGameSpec, state: MatchState) => {
    if (game.duel) {
      const id = game.duel.id;
      const words = state.players[0]!.results.map((r) => ({ q: shortId(r.quizId), outcome: r.outcome, ms: r.ms }));
      setTimeout(() => setScreen({ kind: 'duelResult', id, saving: true }), 900);
      const saveError = words.length ? await submitDuel(id, words).then(() => null, (e: Error) => e.message) : null;
      setTimeout(() => setScreen((cur) => (cur.kind === 'duelResult' && cur.id === id ? { ...cur, saving: false, saveError } : cur)), 950);
      return;
    }
    let newBest = false;
    if (state.players.length === 1) {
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
    // Lascia vedere l'ultima parola un attimo prima dei risultati.
    setTimeout(() => setScreen({ kind: 'results', game, state, newBest, leaderboard: game.server ? null : undefined }), 900);
    if (game.server) {
      const id = game.server.id;
      const words = state.players[0]!.results.map((r) => ({ q: shortId(r.quizId), outcome: r.outcome, ms: r.ms }));
      submitEntry(id, words)
        .then(() => getChallenge(id))
        .then((c) => c.entries, (e: Error) => e.message)
        .then((leaderboard) => setTimeout(() => setScreen((cur) => (cur.kind === 'results' && cur.game === game ? { ...cur, leaderboard } : cur)), 950));
    }
  }, [bests, settings]);

  const goHome = useCallback(() => {
    if (Platform.OS === 'web' && typeof history !== 'undefined' && location.search) history.replaceState(null, '', location.pathname);
    setScreen({ kind: 'home' });
  }, []);

  let body: React.ReactNode = null;
  if (screen.kind === 'loading' || !settings || !(fontsLoaded || fontError)) body = null;
  else if (screen.kind === 'home') {
    body = (
      <HomeScreen me={account.me ?? null} onlineAvailable={!!serverUrl()} notifications={pending} friendsBadge={pending}
        onOffline={() => setScreen({ kind: 'offline' })} onOnline={() => goOnline({ kind: 'onlineMenu' })}
        onNotifications={() => goOnline({ kind: 'friends' })} onProfile={() => setScreen({ kind: 'profile' })}
        onFriends={() => goOnline({ kind: 'friends' })} onSettings={() => setScreen({ kind: 'settings' })} />
    );
  } else if (screen.kind === 'offline') {
    body = <OfflineScreen curve={settings.curve} bests={bests} onSolo={() => setScreen({ kind: 'soloSetup' })}
      onTwoPlayers={() => setScreen({ kind: 'hotseatSetup' })} onBack={goHome} />;
  } else if (screen.kind === 'soloSetup') {
    body = <SoloSetupScreen settings={settings} bests={bests} onSettings={updateSettings} onPlay={() => void startSolo()}
      onBack={() => setScreen({ kind: 'offline' })} />;
  } else if (screen.kind === 'hotseatSetup') {
    body = <HotseatSetupScreen settings={settings} onSettings={updateSettings} onPlay={() => void startHotseat()}
      onBack={() => setScreen({ kind: 'offline' })} />;
  } else if (screen.kind === 'onlineMenu') {
    body = <OnlineMenuScreen toPlay={toPlay} onFriendDuel={() => setScreen({ kind: 'friends' })} onMatches={() => setScreen({ kind: 'matches' })}
      onRoomCode={() => setScreen({ kind: 'online' })} onBack={goHome}
      extra={<>
        <RandomOpponentSection name={account.me?.name ?? ''} level={level} busy={startingDuel}
          onAsync={() => void startDuel(startRandomDuel)} onLive={() => setScreen({ kind: 'liveSearch' })} />
        {onlineError && <Notice tone="error">{onlineError}</Notice>}
      </>} />;
  } else if (screen.kind === 'matches') {
    body = <MatchesScreen onPlay={(d) => void startDuel(() => playDuel(d.id))} onOpen={(d) => setScreen({ kind: 'duelResult', id: d.id, saving: false })}
      onChallenges={() => setScreen({ kind: 'challenges' })} onBack={() => setScreen({ kind: 'onlineMenu' })} />;
  } else if (screen.kind === 'liveSearch') {
    body = <LiveSearchScreen name={account.me?.name ?? ''} rating={level?.rating ?? null} onRoom={(code) => setScreen({ kind: 'online', code })}
      onBack={() => setScreen({ kind: 'onlineMenu' })} />;
  } else if (screen.kind === 'duelResult') {
    body = <DuelResultScreen id={screen.id} name={account.me?.name || t('players.you')} saving={screen.saving} saveError={screen.saveError}
      onAgain={(d) => void startDuel(d.kind === 'friend' && d.opponent ? () => startFriendDuel(d.opponent!.id) : startRandomDuel)}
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
    body = <ChallengeDetail id={screen.id} onPlay={startServerChallenge} onBack={() => { goHome(); goOnline({ kind: 'challenges' }); }} />;
  } else if (screen.kind === 'friends') {
    // Duel in differita with this friend: same words, each plays when they want, counts for the level.
    const challengeFriend = (f: Friend) => startDuel(() => startFriendDuel(f.id));
    const duelFriend = async (f: Friend) => {
      const code = await createRoom(settings.curve);
      await sendInvites([f.id], 'duel', code);
      setScreen({ kind: 'online', code });
    };
    const openInvite = (i: Invite) => {
      void markInviteSeen(i.id).catch(() => {});
      setScreen(i.kind === 'duel' ? { kind: 'online', code: i.ref } : { kind: 'challengeDetail', id: i.ref });
    };
    body = (
      <FriendsScreen initialCode={screen.code}
        onChallenge={challengeFriend} onDuel={duelFriend} onInvite={openInvite} onBack={goHome} />
    );
  } else if (screen.kind === 'profile') {
    body = <ProfileScreen bests={bests} onBack={goHome} />;
  } else if (screen.kind === 'online') {
    body = (
      <OnlineScreen name={account.me?.name ?? ''} curve={settings.curve} voice={settings.voice} initialCode={screen.code} onExit={goHome} />
    );
  } else if (screen.kind === 'local') {
    body = <LocalGame key={screen.game.key} game={screen.game} voice={settings.voice} onFinished={finished} onQuit={goHome} />;
  } else if (screen.kind === 'results') {
    const { game, state } = screen;
    const solo = state.players.length === 1;
    body = (
      <ResultsScreen state={state} newBest={screen.newBest}
        opponent={game.challenge && { name: game.challenge.name, score: game.challenge.score }}
        shareUrl={game.server ? challengeLink(game.server.id)
          : solo && state.players[0]!.results.length
            ? challengeUrl({ ...challengeFromMatch(state, game.curve), name: settings.names[0] || t('share.someone') }) : undefined}
        leaderboard={screen.leaderboard}
        onAgain={game.server ? undefined : () => void (solo ? startSolo() : startHotseat())} onHome={goHome} />
    );
  }

  return (
    <SafeAreaProvider>
      <SafeAreaView style={styles.root}>
        <StatusBar style="light" />
        {body}
      </SafeAreaView>
    </SafeAreaProvider>
  );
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
    const fixed = game.duel?.quizIds ?? game.server?.quizIds ?? game.challenge?.ids;
    return fixed ? prefixDeck(quizzesByShortIds(fixed), rest) : rest;
  }, [game]);
  const ctl = useLocalMatch({ players: game.players, seed: game.seed, deck });
  const opp = game.duel?.opponent;
  const label = game.duel ? (opp ? (typeof opp.solved === 'number' ? t('duels.vsOpponent', { name: opp.name, count: opp.solved }) : t('duels.vsFriend', { name: opp.name })) : t('duels.vsRandom'))
    : game.challenge ? t('results.vs', { a: game.players[0]!.name, b: game.challenge.name })
    : game.server ? t('challenge.title', { name: game.server.creator.name })
      : game.players.length === 1 ? t(`home.curve.${game.curve}`) : undefined;
  return (
    <GameScreen ctl={{ ...ctl, quit: () => (ctl.state.phase === 'countdown' ? onQuit() : ctl.quit()) }} voice={voice}
      onFinished={(s) => onFinished(game, s)} label={label} />
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.bg },
});
