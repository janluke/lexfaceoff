import './i18n';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { Lexend_600SemiBold, Lexend_700Bold, Lexend_800ExtraBold } from '@expo-google-fonts/lexend';
import { Inter_400Regular, Inter_500Medium, Inter_600SemiBold } from '@expo-google-fonts/inter';
import { useTranslation } from 'react-i18next';
import { buildDeck, compareScores, decideMatch, playerScore, prefixDeck, type Curve, type MatchState } from '@lexfaceoff/game-core';
import { getQuizzes, quizzesByShortIds } from '@lexfaceoff/quiz-data';
import { useLocalMatch } from './game/useLocalMatch';
import { challengeFromMatch, challengeUrl, parseChallenge, type Challenge } from './game/challenge';
import { GameScreen } from './screens/GameScreen';
import { HomeScreen } from './screens/HomeScreen';
import { ResultsScreen } from './screens/ResultsScreen';
import { OnlineScreen, type SentInvite } from './screens/OnlineScreen';
import { FriendDuelScreen } from './screens/FriendDuelScreen';
import { InviteSheet } from './components/InviteSheet';
import { useLiveChannel } from './live/live';
import { serverUrl } from './game/online';
import {
  createChallenge, friendsOverview, getChallenge, sendInvites, submitEntry,
  type ChallengeEntry, type Friend, type ServerChallenge,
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
import { Body, Button, Screen, ScreenHeader } from './components/ui';
import { colors } from './theme';
import { prepareMic } from './voice';
import { LocalTournamentsScreen } from './tournaments/LocalTournamentsScreen';
import { LocalTournamentScreen } from './tournaments/LocalTournamentScreen';
import { OnlineTournamentsScreen } from './tournaments/OnlineTournamentsScreen';
import { OrganizeTournamentScreen } from './tournaments/OrganizeTournamentScreen';
import { OnlineTournamentScreen } from './tournaments/OnlineTournamentScreen';
import { loadLocalTournament, saveLocalResult, type LocalTournament } from './tournaments/local';
import { getMatchToPlay, startLiveMatch, submitMatchEntry } from './game/tournamentsApi';
import { Notice } from './components/ui';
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
  | { kind: 'localTournaments' }
  | { kind: 'localTournament'; entry: LocalTournament }
  | { kind: 'onlineTournaments' }
  | { kind: 'organizeTournament' }
  | { kind: 'onlineTournament'; id: string }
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
  seen?: ReadonlySet<string>;
  tournament?: TournamentMatchRef;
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
type OnlineScreenSpec = Extract<Screen, { kind: 'onlineMenu' | 'online' | 'challenges' | 'challengeDetail' | 'friends' | 'friendDuel' | 'onlineTournaments' | 'organizeTournament' | 'onlineTournament' }>;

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

  // Live channel (friends' presence, real-time invites): opens when there is an account session.
  useLiveChannel(!!serverUrl() && account.ready);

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

  const finished = useCallback(async (game: LocalGameSpec, state: MatchState) => {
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
        onTournaments={() => goOnline({ kind: 'onlineTournaments' })}
        onNotifications={() => goOnline({ kind: 'friends' })} onProfile={() => setScreen({ kind: 'profile' })}
        onFriends={() => goOnline({ kind: 'friends' })} onSettings={() => setScreen({ kind: 'settings' })} />
    );
  } else if (screen.kind === 'offline') {
    body = <OfflineScreen curve={settings.curve} bests={bests} onSolo={() => setScreen({ kind: 'soloSetup' })}
      onTwoPlayers={() => setScreen({ kind: 'hotseatSetup' })} onTournament={() => setScreen({ kind: 'localTournaments' })} onBack={goHome} />;
  } else if (screen.kind === 'localTournaments') {
    body = <LocalTournamentsScreen initialNames={settings.names} onBack={() => setScreen({ kind: 'offline' })}
      onOpen={(entry) => setScreen({ kind: 'localTournament', entry })} />;
  } else if (screen.kind === 'localTournament') {
    body = <LocalTournamentScreen entry={screen.entry} onChange={(entry) => setScreen({ kind: 'localTournament', entry })}
      onPlay={(entry, m) => void startLocalTournamentMatch(entry, m)} onBack={() => setScreen({ kind: 'localTournaments' })} onMenu={goHome} />;
  } else if (screen.kind === 'onlineTournaments') {
    body = <OnlineTournamentsScreen onBack={goHome} onOrganize={() => setScreen({ kind: 'organizeTournament' })}
      onOpen={(id) => setScreen({ kind: 'onlineTournament', id })} onAccount={() => goOnline({ kind: 'onlineTournaments' })} />;
  } else if (screen.kind === 'organizeTournament') {
    body = <OrganizeTournamentScreen onBack={() => setScreen({ kind: 'onlineTournaments' })}
      onCreated={(id) => setScreen({ kind: 'onlineTournament', id })} />;
  } else if (screen.kind === 'onlineTournament') {
    body = <OnlineTournamentScreen id={screen.id} onBack={() => setScreen({ kind: 'onlineTournaments' })}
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
    body = <OnlineMenuScreen toPlay={0} onFriendDuel={() => setScreen({ kind: 'friendDuel' })} onMatches={() => setScreen({ kind: 'challenges' })}
      onRoomCode={() => setScreen({ kind: 'online' })} onBack={goHome} />;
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
    body = <FriendsScreen initialCode={screen.code} onChallenge={(f) => setScreen({ kind: 'friendDuel', friend: f })} onBack={goHome} />;
  } else if (screen.kind === 'friendDuel') {
    // In differita: for now the existing same-words challenge, until the in-differita duel replaces it.
    const challengeFriend = async (f: Friend) => {
      const c = await createChallenge(settings.curve);
      await sendInvites([f.id], 'challenge', c.id);
      await startServerChallenge(await getChallenge(c.id));
    };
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
      <SafeAreaView style={styles.root}>
        <StatusBar style="light" />
        {body}
        {!!serverUrl() && (
          <InviteSheet suppressed={screen.kind === 'local' || screen.kind === 'online'}
            onAccept={(i) => setScreen({ kind: 'online', code: i.ref })} />
        )}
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
    const fixed = game.server?.quizIds ?? game.challenge?.ids ?? (game.tournament?.kind === 'online' ? game.tournament.quizIds : undefined);
    return fixed ? prefixDeck(quizzesByShortIds(fixed), rest) : rest;
  }, [game]);
  const ctl = useLocalMatch({ players: game.players, seed: game.seed, deck });
  const label = game.challenge ? t('results.vs', { a: game.players[0]!.name, b: game.challenge.name })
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
