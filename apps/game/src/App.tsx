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
import { OnlineScreen } from './screens/OnlineScreen';
import { serverUrl } from './game/online';
import {
  createChallenge, ensureMe, friendsOverview, getChallenge, getMe, markInviteSeen, sendInvites, submitEntry,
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
import { AccountScreen } from './screens/AccountScreen';
import { shortId } from '@lexfaceoff/quiz-data';
import { Button, ui } from './components/ui';
import { colors } from './theme';
import { prepareMic } from './voice';
import { LocalTournamentsScreen } from './tournaments/LocalTournamentsScreen';
import { LocalTournamentScreen } from './tournaments/LocalTournamentScreen';
import { OnlineTournamentsScreen } from './tournaments/OnlineTournamentsScreen';
import { OrganizeTournamentScreen } from './tournaments/OrganizeTournamentScreen';
import { OnlineTournamentScreen } from './tournaments/OnlineTournamentScreen';
import { loadLocalTournament, saveLocalResult, type LocalTournament } from './tournaments/local';
import { getMatchToPlay, submitMatchEntry } from './game/tournamentsApi';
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
  | { kind: 'online'; code?: string }
  | { kind: 'challenges' }
  | { kind: 'challengeDetail'; id: string }
  | { kind: 'account' }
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
  const { t } = useTranslation();
  const [screen, setScreen] = useState<Screen>({ kind: 'loading' });
  const [settings, setSettings] = useState<Settings | null>(null);
  const [bests, setBests] = useState<Bests>({});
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
      if (amico && serverUrl()) setScreen({ kind: 'friends', code: amico.toUpperCase() });
      else if (sfida && serverUrl()) setScreen({ kind: 'challengeDetail', id: sfida });
      else if (ch) setScreen({ kind: 'challengeIntro', challenge: ch });
      else if (room && serverUrl()) setScreen({ kind: 'online', code: room.toUpperCase() });
      else setScreen({ kind: 'home' });
    })();
  }, []);

  // Richieste e inviti degli amici in attesa (badge sul menu), solo se c'è già una sessione.
  const [pending, setPending] = useState(0);
  useEffect(() => {
    if (screen.kind !== 'home' || !serverUrl()) return;
    const check = () => getMe()
      .then((me) => (me ? friendsOverview() : null))
      .then((o) => setPending(o ? o.incoming.length + o.invites.length : 0))
      .catch(() => {});
    check();
    const id = setInterval(check, 15_000);
    return () => clearInterval(id);
  }, [screen.kind]);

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
      submitEntry(id, settings?.names[0] ?? '', words)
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
      <HomeScreen name={settings.names[0]} onlineAvailable={!!serverUrl()} notifications={pending} friendsBadge={pending}
        onOffline={() => setScreen({ kind: 'offline' })} onOnline={() => setScreen({ kind: 'onlineMenu' })}
        onTournaments={() => setScreen({ kind: 'onlineTournaments' })}
        onNotifications={() => setScreen({ kind: 'friends' })} onProfile={() => setScreen({ kind: 'account' })}
        onFriends={() => setScreen({ kind: 'friends' })} onSettings={() => setScreen({ kind: 'settings' })} />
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
      onOpen={(id) => setScreen({ kind: 'onlineTournament', id })} onAccount={() => setScreen({ kind: 'account' })} />;
  } else if (screen.kind === 'organizeTournament') {
    body = <OrganizeTournamentScreen onBack={() => setScreen({ kind: 'onlineTournaments' })}
      onCreated={(id) => setScreen({ kind: 'onlineTournament', id })} />;
  } else if (screen.kind === 'onlineTournament') {
    body = <OnlineTournamentScreen id={screen.id} onBack={() => setScreen({ kind: 'onlineTournaments' })}
      onPlay={(tid, mid) => startOnlineTournamentMatch(tid, mid)} />;
  } else if (screen.kind === 'soloSetup') {
    body = <SoloSetupScreen settings={settings} bests={bests} onSettings={updateSettings} onPlay={() => void startSolo()}
      onBack={() => setScreen({ kind: 'offline' })} />;
  } else if (screen.kind === 'hotseatSetup') {
    body = <HotseatSetupScreen settings={settings} onSettings={updateSettings} onPlay={() => void startHotseat()}
      onBack={() => setScreen({ kind: 'offline' })} />;
  } else if (screen.kind === 'onlineMenu') {
    body = <OnlineMenuScreen toPlay={0} onFriendDuel={() => setScreen({ kind: 'friends' })} onMatches={() => setScreen({ kind: 'challenges' })}
      onRoomCode={() => setScreen({ kind: 'online' })} onBack={goHome} />;
  } else if (screen.kind === 'settings') {
    body = <SettingsScreen settings={settings} onSettings={updateSettings} onAccount={serverUrl() ? () => setScreen({ kind: 'account' }) : undefined} onBack={goHome} />;
  } else if (screen.kind === 'challengeIntro') {
    const c = screen.challenge;
    body = (
      <View style={ui.screen}>
        <Text style={[ui.title, { fontSize: 28, marginTop: 24 }]}>{t('challenge.title', { name: c.name })}</Text>
        <Text style={ui.text}>{t('challenge.text', { name: c.name, solved: c.score.solved })}</Text>
        <Button label={t('challenge.accept')} primary onPress={() => void startSolo(c)} />
        <Button label={t('results.home')} onPress={goHome} />
      </View>
    );
  } else if (screen.kind === 'challenges') {
    body = <ChallengesScreen curve={settings.curve} onOpen={(id) => setScreen({ kind: 'challengeDetail', id })} onPlay={startServerChallenge} onBack={goHome} />;
  } else if (screen.kind === 'challengeDetail') {
    body = <ChallengeDetail id={screen.id} onPlay={startServerChallenge} onBack={() => { goHome(); setScreen({ kind: 'challenges' }); }} />;
  } else if (screen.kind === 'friends') {
    const challengeFriend = async (f: Friend) => {
      await ensureMe();
      const c = await createChallenge(settings.curve);
      await sendInvites([f.id], 'challenge', c.id);
      startServerChallenge(await getChallenge(c.id));
    };
    const duelFriend = async (f: Friend) => {
      await ensureMe();
      const code = await createRoom(settings.curve);
      await sendInvites([f.id], 'duel', code);
      setScreen({ kind: 'online', code });
    };
    const openInvite = (i: Invite) => {
      void markInviteSeen(i.id).catch(() => {});
      setScreen(i.kind === 'duel' ? { kind: 'online', code: i.ref } : { kind: 'challengeDetail', id: i.ref });
    };
    body = (
      <FriendsScreen name={settings.names[0]} initialCode={screen.code}
        onName={(n) => updateSettings({ ...settings, names: [n, settings.names[1]] })}
        onChallenge={challengeFriend} onDuel={duelFriend} onInvite={openInvite} onBack={goHome} />
    );
  } else if (screen.kind === 'account') {
    body = <AccountScreen onName={(n) => updateSettings({ ...settings, names: [n, settings.names[1]] })} onBack={goHome} />;
  } else if (screen.kind === 'online') {
    body = (
      <OnlineScreen name={settings.names[0]} curve={settings.curve} voice={settings.voice} initialCode={screen.code}
        onName={(n) => updateSettings({ ...settings, names: [n, settings.names[1]] })} onExit={goHome} />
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
