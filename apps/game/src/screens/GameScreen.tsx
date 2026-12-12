import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Check, Flag, Mic, MicOff, Video, VideoOff, X } from 'lucide-react-native';
import {
  clockRunning, compareScores, normalizeWord, playerScore, remainingMs, wordView as viewWord, type Score,
} from '@lexfaceoff/game-core';
import type { MatchController, ViewMatch } from '../game/controller';
import { Keyboard, needsOnScreenKeyboard } from '../components/game/Keyboard';
import { Tiles, type TileTone } from '../components/game/Tiles';
import { TimerRing, timerWidth } from '../components/game/TimerRing';
import { PlayerCard } from '../components/game/PlayerCard';
import { HeardWord, TypedText, VoicePill } from '../components/game/AnswerTexts';
import { IconButton, Monogram } from '../components/ui';
import { nativeDriver, prefersReducedMotion } from '../components/motion';
import { colors, fonts, PLAYER_COLORS, radius, WIDE_BREAKPOINT } from '../theme';
import { VideoView } from '../video/VideoView';
import { hintsForQuiz, hintsOpen, openVoice, voiceSupported } from '../voice';
import { MIC_DENIED, type VoiceSession, type VoiceStatus } from '../voice/types';
import { playSound } from '../sound';
import { useMatchSounds } from '../sound/matchSounds';
import { useBackGuard } from '../nav';
import { QuitConfirm } from '../components/game/QuitConfirm';
import { ExtraWordRule } from '../components/game/ExtraWordRule';

export { PLAYER_COLORS };

/** Live video of an online duel and its controls (each player decides for themselves). */
export interface GameVideo {
  you: number;
  local: unknown;
  remote: unknown;
  /** This player's camera is being sent. */
  camera: boolean;
  mic: boolean;
  /** Media controls shown (online duel). */
  supported: boolean;
  /** The camera button is shown (video allowed for this pair and turned on before the match); defaults to true. */
  cameraAvailable?: boolean;
  onCamera: () => void;
  onMic: () => void;
  onReport?: () => void;
}

/**
 * The match screen. One player: timer ring, clue card, voice line and keyboard.
 * Two players: split screen, one half per player (video or monogram), both timers always
 * visible, clue and tiles only in the half of whoever's turn it is. Halves are stacked on
 * phones (keyboard at the bottom, foldable) and side by side on wide screens.
 */
export function GameScreen({ ctl, voice, onFinished, label, video }: {
  ctl: MatchController;
  voice: boolean;
  onFinished: (s: ViewMatch) => void;
  /** Small caption in the solo header (difficulty, "Sfida di …"). */
  label?: string;
  video?: GameVideo | null;
}) {
  // Keep the screen on during the match (may be unsupported on web: ignored).
  useEffect(() => {
    activateKeepAwakeAsync('game').catch(() => {});
    return () => { void Promise.resolve(deactivateKeepAwake('game')).catch(() => {}); };
  }, []);
  const input = useAnswerInput(ctl, voice, onFinished);
  useMatchSounds(ctl.state, ctl.now());
  const solo = ctl.state.players.length === 1;
  // Back (browser, mouse, Android, TV remote) during the match asks before leaving it.
  const [confirmQuit, setConfirmQuit] = useState(false);
  const inMatch = ctl.state.phase !== 'over';
  useBackGuard(inMatch && (() => setConfirmQuit(true)));
  const stay = useCallback(() => setConfirmQuit(false), []);
  return (
    <View style={styles.fill}>
      {solo ? <SoloLayout ctl={ctl} input={input} label={label} voice={voice} /> : <SplitLayout ctl={ctl} input={input} voice={voice} video={video} />}
      {!solo && <ExtraWordRule state={ctl.state} local={ctl.local} onContinue={ctl.resume} />}
      <QuitConfirm visible={confirmQuit && inMatch} onStay={stay} onQuit={() => { setConfirmQuit(false); ctl.quit(); }} />
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// Input: keyboard, physical keys, voice
// ---------------------------------------------------------------------------------------------

type AnswerInput = ReturnType<typeof useAnswerInput>;

function useAnswerInput(ctl: MatchController, voice: boolean, onFinished: (s: ViewMatch) => void) {
  const s = ctl.state;
  const [, setFrame] = useState(0);
  const [typed, setTyped] = useState('');
  const [typedWrong, setTypedWrong] = useState(0);
  const [heard, setHeard] = useState({ text: '', nonce: 0 });
  const [voiceStatus, setVoiceStatus] = useState<VoiceStatus>('off');
  const [voiceError, setVoiceError] = useState('');
  const voiceRef = useRef<VoiceSession | null>(null);
  const ctlRef = useRef(ctl);
  ctlRef.current = ctl;
  const blocked = useRef(false);

  const myTurn = ctl.local.includes(s.active);
  const playing = s.phase === 'playing' && !!s.word;
  const len = viewWord(s, ctl.now())?.length ?? 0;

  // Continuous redraw for clocks and letters.
  useEffect(() => {
    const id = setInterval(() => setFrame((f) => f + 1), 100);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (s.phase === 'over') onFinished(s);
  }, [s.phase]); // eslint-disable-line react-hooks/exhaustive-deps

  // A new word clears typed letters and the heard word.
  useEffect(() => {
    setTyped('');
    setHeard({ text: '', nonce: 0 });
  }, [s.word?.deckIndex]);

  // Feedback for a wrong answer: sound, haptic and, for a typed word, the red shake that then clears.
  const showWrong = useCallback((shake: boolean) => {
    playSound('wrong');
    if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    if (shake) {
      setTypedWrong((n) => n + 1);
      blocked.current = true;
      setTimeout(() => { blocked.current = false; setTyped(''); setTypedWrong(0); }, 420);
    }
  }, []);

  const trySubmit = useCallback((text: string | string[], fromVoice: boolean) => {
    const r = ctlRef.current.submit(text, fromVoice);
    if (r === 'correct') {
      if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return true;
    }
    // Offline: the local engine answers at once. Online: 'pending', and the verdict arrives with the
    // updated state (a solved word, or `wrong` that grows), handled by the effect below.
    if (r === 'wrong') showWrong(!fromVoice);
    return false;
  }, [showWrong]);

  // Online the wrong answer is told by the server: watch the shared wrong count grow on our turn.
  const wrong = s.word?.wrong ?? 0;
  const prevWrong = useRef(wrong);
  useEffect(() => {
    if (ctl.online && myTurn && wrong > prevWrong.current) showWrong(typed.length > 0);
    prevWrong.current = wrong;
  }, [wrong, ctl.online, myTurn, typed.length, showWrong]);

  const onKey = useCallback((key: string) => {
    if (!playing || !myTurn || blocked.current) return;
    if (key === 'Backspace') setTyped((x) => x.slice(0, -1));
    else if (key === 'Enter') { if (typed) trySubmit(typed, false); }
    else {
      const ch = normalizeWord(key);
      if (ch.length !== 1) return;
      const next = (typed + ch).slice(0, len);
      setTyped(next);
      if (next.length === len) trySubmit(next, false);
    }
  }, [playing, myTurn, typed, len, trySubmit]);

  // Physical keyboard on web (PC).
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const h = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Backspace' || e.key === 'Enter' || e.key.length === 1) { e.preventDefault(); onKey(e.key); }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onKey]);

  // ---- Voice ----
  useEffect(() => {
    if (!voice || !voiceSupported) return;
    let cancelled = false;
    openVoice({
      onStatus: (st, detail) => {
        setVoiceStatus(st);
        if (st === 'error') setVoiceError(detail ?? '');
      },
      onText: (texts, final) => {
        const c = ctlRef.current;
        if (!c.state.word || c.state.phase !== 'playing' || !c.local.includes(c.state.active)) return;
        // The answer is checked where the word is: locally offline, on the server online. We send the
        // raw transcript; a voice attempt that is not the answer is ignored, not counted as an error.
        // All the recognizer's candidates go in one submit: the server verifies them in a single round-trip.
        if (trySubmit(texts, true)) return;
        // Only a finished utterance that was not the answer is shown, in red.
        if (final && texts[0]?.trim()) setHeard((h) => ({ text: texts[0]!.trim(), nonce: h.nonce + 1 }));
      },
    }).then((v) => {
      if (cancelled) v.close();
      else voiceRef.current = v;
    }).catch((e) => { setVoiceStatus('error'); setVoiceError(String(e?.message ?? e)); });
    return () => {
      cancelled = true;
      voiceRef.current?.close();
      voiceRef.current = null;
    };
  }, [voice, trySubmit]);

  const listenKey = playing && myTurn ? `${s.word!.deckIndex}` : '';
  useEffect(() => {
    const v = voiceRef.current;
    if (!v) return;
    // Offline we have the word, so the Vosk grammar can include it; online we don't, so a general one.
    if (listenKey && s.word) v.listen('quiz' in s.word ? hintsForQuiz(s.word.quiz) : hintsOpen());
    else v.pause();
  }, [listenKey, voiceStatus === 'ready' || voiceStatus === 'listening']); // eslint-disable-line react-hooks/exhaustive-deps

  let pill: 'listening' | 'paused' | 'loading' | 'error' | null = null;
  if (voice) {
    if (!voiceSupported || voiceStatus === 'error' || voiceError) pill = 'error';
    else if (voiceStatus === 'loading' || voiceStatus === 'off') pill = 'loading';
    else pill = listenKey ? 'listening' : 'paused';
  }
  return { typed, typedWrong, heard, onKey, myTurn, playing, pill, micDenied: voiceError === MIC_DENIED };
}

// ---------------------------------------------------------------------------------------------
// Shared pieces
// ---------------------------------------------------------------------------------------------

/** Tiles for the current word, or the full word during the pause after it. Works on the online view too. */
function tileView(s: ViewMatch, now: number): { letters: (string | null)[]; tone: TileTone } | null {
  // The duel can also end on a solved word (the extra word after a time-out on equal words).
  if (s.last && (s.phase === 'feedback' || s.phase === 'hold' || (s.phase === 'over' && s.last.result.outcome === 'solved'))) {
    return { letters: [...s.last.result.word], tone: s.last.result.outcome === 'solved' ? 'good' : 'timeout' };
  }
  const w = viewWord(s, now);
  return w ? { letters: w.mask, tone: 'normal' } : null;
}

function Countdown({ s, now, color }: { s: ViewMatch; now: number; color: string }) {
  const { t } = useTranslation();
  const n = s.phaseUntil ? Math.ceil((s.phaseUntil - now) / 1000) : 0;
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (prefersReducedMotion()) return;
    scale.setValue(1.5);
    Animated.spring(scale, { toValue: 1, useNativeDriver: nativeDriver, speed: 12, bounciness: 10 }).start();
  }, [n, scale]);
  return (
    <Animated.Text accessibilityLiveRegion="assertive" style={[styles.countdown, { color, transform: [{ scale }] }]}>
      {n > 0 ? n : t('game.ready')}
    </Animated.Text>
  );
}

/**
 * The word and, below it, its definition in a separate box of fixed size with the text centred
 * both ways (as viewers know it from TV), so the box never jumps when the next word comes.
 * The definition stays visible after the word is solved. `width` is the space for the tiles.
 */
function WordBoard({ s, now, width, compact, split, glow, fade }: {
  s: ViewMatch; now: number; width: number; compact?: boolean; split?: boolean; glow: string;
  /** Opacity of the content (not of the box): the duel fades it while the box changes half. */
  fade?: Animated.Value;
}) {
  const view = tileView(s, now);
  if (!view) return null;
  const clue = viewWord(s, now)?.clue ?? '';
  const long = clue.length > 60;
  const size = compact ? (long ? 15 : 17) : (long ? 18 : 20);
  return (
    <View style={[styles.board, compact && { gap: 10 }]}>
      <Animated.View style={{ opacity: fade ?? 1 }}>
        <Tiles letters={view.letters} tone={view.tone} width={width} maxSize={compact ? 44 : 56} glow={glow} />
      </Animated.View>
      <View style={[styles.clueBox, split && styles.clueBoxSplit, { height: compact ? CLUE_BOX_COMPACT : CLUE_BOX }]}>
        <Animated.Text style={[styles.clue, { fontSize: size, lineHeight: Math.round(size * 1.34), opacity: fade ?? 1 }]} numberOfLines={3}
          accessibilityLiveRegion="polite">{clue}</Animated.Text>
        {s.word && <ReadingBar s={s} now={now} color={glow} />}
      </View>
    </View>
  );
}

/**
 * Reading time of a new word (clock stopped, as when the TV host reads the definition):
 * a thin bar along the bottom of the definition box fills up, then fades out as the clock starts.
 */
function ReadingBar({ s, now, color }: { s: ViewMatch; now: number; color: string }) {
  const w = s.word!;
  const reading = s.phase === 'playing' && now < w.startedAt;
  const fill = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(0)).current;
  const total = w.startedAt - w.shownAt;
  const left = reading ? w.startedAt - now : 0;
  useEffect(() => {
    if (!reading || total <= 0) return;
    fill.setValue(Math.min(1, Math.max(0, 1 - left / total)));
    opacity.setValue(1);
    const run = Animated.sequence([
      Animated.timing(fill, { toValue: 1, duration: left, easing: Easing.linear, useNativeDriver: false }),
      Animated.timing(opacity, { toValue: 0, duration: prefersReducedMotion() ? 0 : 200, useNativeDriver: false }),
    ]);
    run.start();
    return () => run.stop();
    // One run per word: `now` moves every frame and the animation follows on its own,
    // so the end of the reading time must not restart (or stop) it.
  }, [w.deckIndex, w.startedAt]);
  return (
    <Animated.View pointerEvents="none" style={[styles.readingTrack, { opacity }]}
      accessibilityRole="progressbar" accessibilityElementsHidden={!reading}>
      <Animated.View style={[styles.readingFill, { backgroundColor: color, width: fill.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }) }]} />
    </Animated.View>
  );
}

/** Fixed heights of the definition box: three lines of text plus padding. */
const CLUE_BOX = 116;
const CLUE_BOX_COMPACT = 92;

/** Duel: how long the solved word stays in the solver's half before the box moves on. */
const SOLVED_HOLD_MS = 300;
/** Duel: duration of the box moving from one half to the other. */
const HANDOVER_MS = 240;

// ---------------------------------------------------------------------------------------------
// Solo
// ---------------------------------------------------------------------------------------------

function SoloLayout({ ctl, input, label, voice }: { ctl: MatchController; input: AnswerInput; label?: string; voice: boolean }) {
  const { t } = useTranslation();
  const s = ctl.state;
  const now = ctl.now();
  const [w, setW] = useState(360);
  const p = s.players[0]!;
  const color = PLAYER_COLORS[0];
  const showKeyboard = needsOnScreenKeyboard();
  const soloRing = w < 380 ? 124 : w < 500 ? 140 : 170;
  return (
    <View style={styles.solo} onLayout={(e: LayoutChangeEvent) => setW(Math.min(e.nativeEvent.layout.width, 560))}>
      <View style={styles.soloHeader}>
        <IconButton icon={X} label={t('game.quit')} onPress={ctl.quit} />
        {!!label && <Text style={styles.headerLabel} numberOfLines={1}>{label}</Text>}
        <View style={styles.scorePill} accessible accessibilityLabel={t('game.score', { count: playerScore(p).solved })}>
          <Check size={16} color={colors.good} strokeWidth={3} />
          <Text style={styles.scoreNum}>{playerScore(p).solved}</Text>
        </View>
      </View>
      {/* The ring sits on the centre line; the hundredths tab sticks out to its right. */}
      <View style={{ alignItems: 'center', paddingLeft: timerWidth(soloRing) - soloRing }}>
        <TimerRing ms={remainingMs(s, 0, now)} running={clockRunning(s, 0, now)} total={s.rules.playerTimeMs} color={color} size={soloRing} />
      </View>
      {s.phase === 'countdown' ? (
        <View style={styles.countdownBox}><Countdown s={s} now={now} color={color} /></View>
      ) : (
        <View style={{ marginTop: 16 }}><WordBoard s={s} now={now} width={w - 24} glow={color} /></View>
      )}
      {input.pill && <VoicePill status={input.pill} color={color} />}
      {input.micDenied && <Text style={styles.note}>{t('game.micDenied')}</Text>}
      {voice && <HeardWord text={input.heard.text} nonce={input.heard.nonce} />}
      <View style={{ flex: 1 }} />
      <TypedText text={input.playing ? input.typed : ''} color={color} wrong={input.typedWrong > 0} nonce={input.typedWrong} />
      {showKeyboard && <Keyboard onKey={input.onKey} disabled={!input.playing} />}
    </View>
  );
}

// ---------------------------------------------------------------------------------------------
// Split screen (two players: same device or online)
// ---------------------------------------------------------------------------------------------

function SplitLayout({ ctl, input, voice, video }: { ctl: MatchController; input: AnswerInput; voice: boolean; video?: GameVideo | null }) {
  const { t } = useTranslation();
  const s = ctl.state;
  const now = ctl.now();
  const { width } = useWindowDimensions();
  const wide = width >= WIDE_BREAKPOINT;
  const [kbCollapsed, setKbCollapsed] = useState(false);
  const [area, setArea] = useState({ w: width, h: 600 });
  const online = !!video;
  // Online: you are always the first half (left / bottom near the keyboard is the second half on phones).
  const me = video?.you ?? 0;
  const order = wide ? (online ? [me, 1 - me] : [0, 1]) : (online ? [1 - me, me] : [0, 1]);
  const gap = 3;
  const half = wide ? { w: (area.w - gap) / 2, h: area.h } : { w: area.w, h: (area.h - gap) / 2 };
  const showKeyboard = needsOnScreenKeyboard();
  const cameraOn = !!video && video.camera && !!video.local;
  const turn = useTurnHandover(s);
  const localTurn = ctl.local.includes(s.active);
  const localOwner = ctl.local.includes(turn.owner);
  const ownerColor = PLAYER_COLORS[turn.owner]!;
  // The box leaving for the other half (after a solved word) swooshes.
  useEffect(() => { if (turn.moving) playSound('turn'); }, [turn.moving]);

  // The word box lives above both halves and slides from one to the other on a hand-over.
  const slot = order.indexOf(turn.owner);
  const pos = useRef(new Animated.Value(slot)).current;
  const fade = useRef(new Animated.Value(1)).current;
  const movedAt = useRef(slot);
  useEffect(() => {
    if (movedAt.current === slot || prefersReducedMotion()) { pos.setValue(slot); movedAt.current = slot; return; }
    movedAt.current = slot;
    Animated.timing(pos, { toValue: slot, duration: HANDOVER_MS, easing: Easing.inOut(Easing.cubic), useNativeDriver: nativeDriver }).start();
  }, [slot, pos]);
  // Content fades out while the box moves and the next word fades in when it arrives.
  const contentKey = s.phase === 'feedback' && turn.moving ? 'leaving' : `${s.word?.deckIndex ?? -1}`;
  useEffect(() => {
    if (prefersReducedMotion()) { fade.setValue(1); return; }
    Animated.timing(fade, { toValue: contentKey === 'leaving' ? 0 : 1, duration: contentKey === 'leaving' ? HANDOVER_MS / 2 : 120, useNativeDriver: nativeDriver }).start();
  }, [contentKey, fade]);

  const exit = <IconButton icon={X} label={t('game.quit')} onPress={ctl.quit} translucent />;
  const mediaControls = video?.supported ? (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <IconButton icon={video.mic ? Mic : MicOff} active={video.mic} translucent label={t(video.mic ? 'video.micTurnOff' : 'video.micTurnOn')} onPress={video.onMic} />
      {video.cameraAvailable !== false && (
        <IconButton icon={video.camera ? Video : VideoOff} active={video.camera} translucent label={t(video.camera ? 'video.cameraTurnOff' : 'video.cameraTurnOn')} onPress={video.onCamera} />
      )}
    </View>
  ) : null;

  // Who would win if the match ended now: more words, then more time left at the last solved word.
  const leader = (() => {
    const [a, b] = s.players.map((p) => playerScore(p)) as [Score, Score];
    const c = compareScores(a, b);
    return c > 0 ? 0 : c < 0 ? 1 : null;
  })();
  const playing = s.phase === 'playing';
  const showBoard = s.phase !== 'countdown';
  const translate = pos.interpolate({ inputRange: [0, 1], outputRange: [0, (wide ? half.w : half.h) + gap] });

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column', gap }}
        onLayout={(e: LayoutChangeEvent) => setArea({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {order.map((i, p) => {
          const stream = video ? (i === me ? (video.camera ? video.local : null) : video.remote) : null;
          const isActive = i === turn.owner && s.phase !== 'over';
          // Phones: mic and camera go under your own card (the exit sits between the halves).
          const extras: ReactNode = !wide && online && i === me ? mediaControls : null;
          const defaultName = t(i ? 'players.p2' : 'players.p1');
          const localHalf = ctl.local.includes(i);
          return (
            <Half key={i} name={s.players[i]!.name} color={PLAYER_COLORS[i]!} active={isActive} hideMark={!wide && isActive && showBoard} stream={stream} mirror={i === me}
              muted={i === me} extras={extras} inset={topInset(wide, p, online && !!video?.supported)}
              letter={s.players[i]!.name === defaultName ? String(i + 1) : undefined}
              onReport={!localHalf && video?.remote ? video.onReport : undefined}
              clock={<TimerRing ms={remainingMs(s, i, now)} running={clockRunning(s, i, now)} total={s.rules.playerTimeMs} color={PLAYER_COLORS[i]!}
                size={wide ? 96 : 72} stroke={wide ? 7 : 6} active={isActive} markMs={s.players[i]!.lastSolveRemainingMs} />}
              card={<PlayerCard name={s.players[i]!.name} color={PLAYER_COLORS[i]!} solved={playerScore(s.players[i]!).solved}
                lastMs={s.players[i]!.lastSolveRemainingMs} leading={leader === i} big={wide} />}>
              {s.phase === 'countdown' && isActive && <Countdown s={s} now={now} color={PLAYER_COLORS[i]!} />}
            </Half>
          );
        })}
        {showBoard && (
          <Animated.View pointerEvents="box-none" style={[styles.boardLayer, { width: half.w, height: half.h, paddingBottom: wide ? 10 : PHONE_EXIT_CLEARANCE,
            transform: [wide ? { translateX: translate } : { translateY: translate }] }]}>
            <View style={{ gap: 4 }}>
              {playing && localOwner && voice && !cameraOn && input.pill && <VoicePill status={input.pill} color={ownerColor} />}
              {playing && localOwner && voice && <HeardWord text={input.heard.text} nonce={input.heard.nonce} size={wide ? 34 : 26} />}
              {playing && localOwner && <TypedText text={input.typed} color={ownerColor} size={wide ? 30 : 24} wrong={input.typedWrong > 0} nonce={input.typedWrong} />}
              <WordBoard s={s} now={now} width={half.w - 20} compact={!wide} split glow={ownerColor} fade={fade} />
            </View>
          </Animated.View>
        )}
      </View>
      {wide && (
        <View style={styles.wideControls} pointerEvents="box-none">{online && mediaControls}{exit}</View>
      )}
      {!wide && (
        // Phones: the exit sits on the line between the two halves.
        <View pointerEvents="box-none" style={[styles.phoneExit, { top: half.h + gap / 2 - 22 }]}>
          <IconButton icon={X} label={t('game.quit')} onPress={ctl.quit} style={{ backgroundColor: colors.bg }} />
        </View>
      )}
      {showKeyboard && (
        <View style={{ paddingTop: kbCollapsed ? 0 : 14, paddingBottom: 8 }}>
          <Keyboard onKey={input.onKey} disabled={!input.playing || !localTurn} collapsed={kbCollapsed}
            onCollapse={wide ? undefined : () => setKbCollapsed(true)} onExpand={() => setKbCollapsed(false)} />
        </View>
      )}
    </View>
  );
}

/**
 * Whose half shows the word. After a solved word the state already names the next player, but
 * the solved word first stays with who found it for SOLVED_HOLD_MS; then the box moves on.
 */
function useTurnHandover(s: ViewMatch): { owner: number; moving: boolean } {
  // Also after a time-out that gives the other player an extra word (phase hold).
  const solver = (s.phase === 'feedback' || s.phase === 'hold') && s.last ? s.last.player : null;
  const handover = solver !== null && solver !== s.active;
  const key = handover ? `${s.last!.result.quizId}:${solver}` : '';
  const [released, setReleased] = useState('');
  useEffect(() => {
    if (!key) return;
    const id = setTimeout(() => setReleased(key), prefersReducedMotion() ? 0 : SOLVED_HOLD_MS);
    return () => clearTimeout(id);
  }, [key]);
  const holding = handover && released !== key;
  return { owner: holding ? solver! : s.active, moving: handover && !holding };
}

/** Phones: room kept free around the exit button that sits on the line between the halves. */
const PHONE_EXIT_CLEARANCE = 26;

/**
 * Padding of a half's top row: the timer hugs the outer-left edge and the card the right edge,
 * clear of the controls in the middle of the screen (PC) or of the exit on the dividing line (phones).
 */
function topInset(wide: boolean, slot: number, media: boolean): { top: number; left: number; right: number } {
  if (!wide) return { top: slot === 0 ? 12 : PHONE_EXIT_CLEARANCE, left: 12, right: 12 };
  // PC: the exit (and, online, mic and camera) are centred at the top between the halves.
  const middle = media ? 90 : 36;
  return slot === 0 ? { top: 16, left: 16, right: middle } : { top: 16, left: middle, right: 16 };
}

function Half({ name, letter, color, active, hideMark, stream, mirror, muted, clock, card, extras, inset, onReport, children }: {
  name: string; letter?: string; color: string; active: boolean; stream: unknown; mirror: boolean; muted: boolean;
  /** Phones: the word box covers the half, so the monogram placeholder steps aside. */
  hideMark?: boolean;
  clock: ReactNode; card: ReactNode; extras?: ReactNode; inset: { top: number; left: number; right: number };
  onReport?: () => void; children: ReactNode;
}) {
  const { t } = useTranslation();
  const glow = useRef(new Animated.Value(active ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(glow, { toValue: active ? 1 : 0, duration: 250, useNativeDriver: false }).start();
  }, [active, glow]);
  const mark = useRef(new Animated.Value(hideMark ? 0 : 0.8)).current;
  useEffect(() => {
    Animated.timing(mark, { toValue: hideMark ? 0 : 0.8, duration: HANDOVER_MS, useNativeDriver: nativeDriver }).start();
  }, [hideMark, mark]);
  return (
    <View style={[styles.half, { backgroundColor: color === PLAYER_COLORS[0] ? '#1C1730' : '#141B2C' }]}>
      {stream ? <VideoView stream={stream} mirror={mirror} muted={muted} style={StyleSheet.absoluteFill} /> : (
        <View style={[StyleSheet.absoluteFill, styles.center]}>
          <Animated.View style={{ opacity: mark }}><Monogram name={letter ?? name} color={color} size={120} /></Animated.View>
        </View>
      )}
      {!active && <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(13,11,30,0.35)' }]} pointerEvents="none" />}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderWidth: 3, borderColor: color, opacity: glow }]} />
      <View style={[styles.halfTop, inset]}>
        {clock}
        <View style={styles.halfSide}>
          {card}
          {(extras || onReport) && (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {extras}
              {onReport && <IconButton icon={Flag} translucent label={t('video.report')} onPress={onReport} />}
            </View>
          )}
        </View>
      </View>
      <View style={styles.halfBottom}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  solo: { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 12, paddingTop: 12, paddingBottom: 10, gap: 12 },
  soloHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  headerLabel: { flex: 1, textAlign: 'center', color: colors.muted, fontFamily: fonts.bodySemi, fontSize: 13, letterSpacing: 1.2, textTransform: 'uppercase' },
  scorePill: { height: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: colors.panel, flexDirection: 'row', alignItems: 'center', gap: 8 },
  scoreNum: { color: colors.text, fontFamily: fonts.displayHeavy, fontSize: 18 },
  countdownBox: { minHeight: 170, alignItems: 'center', justifyContent: 'center' },
  countdown: { fontFamily: fonts.displayHeavy, fontSize: 72, textAlign: 'center' },
  board: { alignItems: 'center', gap: 14, alignSelf: 'stretch' },
  clueBox: { alignSelf: 'stretch', backgroundColor: colors.panel, borderRadius: radius.xl, paddingHorizontal: 18, alignItems: 'center', justifyContent: 'center' },
  readingTrack: { position: 'absolute', left: 18, right: 18, bottom: 10, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.10)', overflow: 'hidden' },
  readingFill: { height: '100%', borderRadius: 2 },
  clueBoxSplit: { backgroundColor: 'rgba(13,11,30,0.92)' },
  clue: { color: colors.text, fontFamily: fonts.bodyMedium, textAlign: 'center' },
  note: { color: colors.muted, fontFamily: fonts.body, fontSize: 13, textAlign: 'center' },
  half: { flex: 1, overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center' },
  halfTop: { position: 'absolute', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  halfSide: { alignItems: 'flex-end', gap: 8, flexShrink: 1, minWidth: 0 },
  phoneExit: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  wideControls: { position: 'absolute', top: 16, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 8 },
  halfBottom: { position: 'absolute', left: 10, right: 10, bottom: 10, alignItems: 'stretch' },
  boardLayer: { position: 'absolute', left: 0, top: 0, justifyContent: 'flex-end', padding: 10 },
});
