import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Animated, Platform, StyleSheet, Text, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';
import { useTranslation } from 'react-i18next';
import * as Haptics from 'expo-haptics';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Check, Flag, Mic, MicOff, Video, VideoOff, X } from 'lucide-react-native';
import {
  currentMask, findAnswerInTranscript, normalizeWord, playerScore, remainingMs, type MatchState,
} from '@lexfaceoff/game-core';
import type { MatchController } from '../game/controller';
import { Keyboard } from '../components/game/Keyboard';
import { Tiles, type TileTone } from '../components/game/Tiles';
import { TimerRing } from '../components/game/TimerRing';
import { PlayerPill } from '../components/game/PlayerPill';
import { HeardWord, TypedText, VoicePill } from '../components/game/AnswerTexts';
import { IconButton, Monogram } from '../components/ui';
import { nativeDriver, prefersReducedMotion } from '../components/motion';
import { colors, fonts, PLAYER_COLORS, radius, WIDE_BREAKPOINT } from '../theme';
import { VideoView } from '../video/VideoView';
import { hintsForQuiz, openVoice, voiceSupported } from '../voice';
import { MIC_DENIED, type VoiceSession, type VoiceStatus } from '../voice/types';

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
  onFinished: (s: MatchState) => void;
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
  const solo = ctl.state.players.length === 1;
  return solo ? <SoloLayout ctl={ctl} input={input} label={label} voice={voice} /> : <SplitLayout ctl={ctl} input={input} voice={voice} video={video} />;
}

// ---------------------------------------------------------------------------------------------
// Input: keyboard, physical keys, voice
// ---------------------------------------------------------------------------------------------

type AnswerInput = ReturnType<typeof useAnswerInput>;

function useAnswerInput(ctl: MatchController, voice: boolean, onFinished: (s: MatchState) => void) {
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
  const len = normalizeWord(s.word?.quiz.word ?? '').length;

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

  const trySubmit = useCallback((text: string, fromVoice: boolean) => {
    const r = ctlRef.current.submit(text);
    if (r === 'correct') {
      if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      return true;
    }
    if (r === 'wrong') {
      if (Platform.OS !== 'web') void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      if (!fromVoice) {
        // The typed word shakes in red, then clears.
        setTypedWrong((n) => n + 1);
        blocked.current = true;
        setTimeout(() => { blocked.current = false; setTyped(''); setTypedWrong(0); }, 420);
      }
    }
    return false;
  }, []);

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
        const w = c.state.word?.quiz;
        if (!w || c.state.phase !== 'playing' || !c.local.includes(c.state.active)) return;
        for (const text of texts) {
          const hit = findAnswerInTranscript(text, w.word, { accepted: w.accepted });
          if (hit && trySubmit(hit, true)) return;
        }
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
    if (listenKey && s.word) v.listen(hintsForQuiz(s.word.quiz));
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

/** Tiles for the current word, or the full word during the pause after it. */
function wordView(s: MatchState, now: number): { letters: (string | null)[]; tone: TileTone } | null {
  if (s.phase === 'feedback' && s.last) {
    return { letters: [...s.last.result.word], tone: s.last.result.outcome === 'solved' ? 'good' : 'timeout' };
  }
  const mask = currentMask(s, now);
  return s.word && mask ? { letters: mask, tone: 'normal' } : null;
}

function Countdown({ s, now, color }: { s: MatchState; now: number; color: string }) {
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

/** Definition plus tiles on a card. `width` is the space available for the tiles. */
function ClueCard({ s, now, width, compact, split, glow }: { s: MatchState; now: number; width: number; compact?: boolean; split?: boolean; glow: string }) {
  const view = wordView(s, now);
  const { t } = useTranslation();
  if (!view) return null;
  const clue = s.phase === 'feedback' && s.last
    ? t(s.last.result.outcome === 'solved' ? 'game.solved' : 'game.timeoutWas')
    : s.word?.quiz.clue ?? '';
  const solved = s.phase === 'feedback' && s.last?.result.outcome === 'solved';
  return (
    <View style={[styles.card, split && styles.cardSplit, compact && styles.cardCompact]}>
      <Text style={[styles.clue, compact && { fontSize: 18 }, s.phase === 'feedback' && { color: solved ? colors.good : colors.soft, fontFamily: fonts.bodySemi }]}
        accessibilityLiveRegion="polite">{clue}</Text>
      <Tiles letters={view.letters} tone={view.tone} width={width - (compact ? 24 : 32)} maxSize={compact ? 44 : 56} glow={glow} />
    </View>
  );
}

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
  const showKeyboard = Platform.OS !== 'web' || w < WIDE_BREAKPOINT;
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
      <View style={{ alignItems: 'center' }}>
        <TimerRing ms={remainingMs(s, 0, now)} total={s.rules.playerTimeMs} color={color} size={w < 380 ? 132 : 150} caption={t('game.seconds')} />
      </View>
      {s.phase === 'countdown' ? (
        <View style={styles.countdownBox}><Countdown s={s} now={now} color={color} /></View>
      ) : (
        <ClueCard s={s} now={now} width={w - 24} glow={color} />
      )}
      {input.pill && <VoicePill status={input.pill} color={color} />}
      {input.micDenied && <Text style={styles.note}>{t('game.micDenied')}</Text>}
      {voice && <HeardWord text={input.heard.text} nonce={input.heard.nonce} />}
      <View style={{ flex: 1 }} />
      <TypedText text={input.typed} color={color} wrong={input.typedWrong > 0} nonce={input.typedWrong} />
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
  const online = !!video;
  // Online: you are always the first half (left / bottom near the keyboard is the second half on phones).
  const me = video?.you ?? 0;
  const order = wide ? (online ? [me, 1 - me] : [0, 1]) : (online ? [1 - me, me] : [0, 1]);
  const halfWidth = wide ? width / 2 : width;
  const localTurn = ctl.local.includes(s.active);
  const showKeyboard = Platform.OS !== 'web' || !wide;
  const cameraOn = !!video && video.camera && !!video.local;

  const exit = <IconButton icon={X} label={t('game.quit')} onPress={ctl.quit} translucent />;
  const mediaControls = video?.supported ? (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <IconButton icon={video.mic ? Mic : MicOff} active={video.mic} translucent label={t(video.mic ? 'video.micTurnOff' : 'video.micTurnOn')} onPress={video.onMic} />
      {video.cameraAvailable !== false && (
        <IconButton icon={video.camera ? Video : VideoOff} active={video.camera} translucent label={t(video.camera ? 'video.cameraTurnOff' : 'video.cameraTurnOn')} onPress={video.onCamera} />
      )}
    </View>
  ) : null;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <View style={{ flex: 1, flexDirection: wide ? 'row' : 'column', gap: 3 }}>
        {order.map((i, pos) => {
          const stream = video ? (i === me ? (video.camera ? video.local : null) : video.remote) : null;
          const isActive = i === s.active && s.phase !== 'over';
          const topLeft: ReactNode = wide ? null : pos === 0 ? exit : online ? mediaControls : null;
          const defaultName = t(i ? 'players.p2' : 'players.p1');
          const answerHere = isActive && s.phase !== 'countdown';
          const localHalf = ctl.local.includes(i);
          const noCamera = !cameraOn;
          return (
            <Half key={i} name={s.players[i]!.name} color={PLAYER_COLORS[i]!} active={isActive} stream={stream} mirror={i === me}
              muted={i === me} topLeft={topLeft} pillLeft={wide && pos === 0}
              letter={s.players[i]!.name === defaultName ? String(i + 1) : undefined}
              onReport={!localHalf && video?.remote ? video.onReport : undefined}
              pill={<PlayerPill name={s.players[i]!.name} ms={remainingMs(s, i, now)} total={s.rules.playerTimeMs} color={PLAYER_COLORS[i]!}
                solved={playerScore(s.players[i]!).solved} active={isActive} big={wide} />}>
              {s.phase === 'countdown' && isActive && <Countdown s={s} now={now} color={PLAYER_COLORS[i]!} />}
              {answerHere && (
                <View style={{ gap: 4 }}>
                  {localHalf && voice && noCamera && input.pill && <VoicePill status={input.pill} color={PLAYER_COLORS[i]!} />}
                  {localHalf && voice && <HeardWord text={input.heard.text} nonce={input.heard.nonce} size={wide ? 34 : 26} />}
                  {localHalf && <TypedText text={input.typed} color={PLAYER_COLORS[i]!} size={wide ? 30 : 24} wrong={input.typedWrong > 0} nonce={input.typedWrong} />}
                  <ClueCard s={s} now={now} width={halfWidth - 20} compact={!wide} split glow={PLAYER_COLORS[i]!} />
                </View>
              )}
            </Half>
          );
        })}
      </View>
      {wide && (
        <View style={styles.wideControls} pointerEvents="box-none">{online && mediaControls}{exit}</View>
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

function Half({ name, letter, color, active, stream, mirror, muted, topLeft, pill, pillLeft, onReport, children }: {
  name: string; letter?: string; color: string; active: boolean; stream: unknown; mirror: boolean; muted: boolean;
  topLeft: ReactNode; pill: ReactNode; pillLeft?: boolean; onReport?: () => void; children: ReactNode;
}) {
  const { t } = useTranslation();
  const glow = useRef(new Animated.Value(active ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(glow, { toValue: active ? 1 : 0, duration: 250, useNativeDriver: false }).start();
  }, [active, glow]);
  return (
    <View style={[styles.half, { backgroundColor: color === PLAYER_COLORS[0] ? '#1C1730' : '#141B2C' }]}>
      {stream ? <VideoView stream={stream} mirror={mirror} muted={muted} style={StyleSheet.absoluteFill} /> : (
        <View style={[StyleSheet.absoluteFill, styles.center]}>
          <View style={{ opacity: 0.8 }}><Monogram name={letter ?? name} color={color} size={120} /></View>
        </View>
      )}
      {!active && <View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(13,11,30,0.35)' }]} pointerEvents="none" />}
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderWidth: 3, borderColor: color, opacity: glow }]} />
      <View style={styles.halfTop}>
        {pillLeft ? pill : <View style={{ flexDirection: 'row', gap: 8 }}>{topLeft}</View>}
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', flexShrink: 1 }}>
          {onReport && <IconButton icon={Flag} translucent label={t('video.report')} onPress={onReport} />}
          {!pillLeft && pill}
        </View>
      </View>
      <View style={styles.halfBottom}>{children}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  solo: { flex: 1, width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 12, paddingTop: 12, paddingBottom: 10, gap: 12 },
  soloHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  headerLabel: { flex: 1, textAlign: 'center', color: colors.muted, fontFamily: fonts.bodySemi, fontSize: 13, letterSpacing: 1.2, textTransform: 'uppercase' },
  scorePill: { height: 44, paddingHorizontal: 14, borderRadius: 22, backgroundColor: colors.panel, flexDirection: 'row', alignItems: 'center', gap: 8 },
  scoreNum: { color: colors.text, fontFamily: fonts.displayHeavy, fontSize: 18 },
  countdownBox: { minHeight: 170, alignItems: 'center', justifyContent: 'center' },
  countdown: { fontFamily: fonts.displayHeavy, fontSize: 72, textAlign: 'center' },
  card: { backgroundColor: colors.panel, borderRadius: radius.xl, paddingVertical: 18, paddingHorizontal: 16, alignItems: 'center', gap: 18 },
  cardSplit: { backgroundColor: 'rgba(13,11,30,0.92)' },
  cardCompact: { paddingVertical: 12, paddingHorizontal: 12, gap: 12 },
  clue: { color: colors.text, fontFamily: fonts.bodyMedium, fontSize: 21, lineHeight: 28, textAlign: 'center' },
  note: { color: colors.muted, fontFamily: fonts.body, fontSize: 13, textAlign: 'center' },
  half: { flex: 1, overflow: 'hidden' },
  center: { alignItems: 'center', justifyContent: 'center' },
  halfTop: { position: 'absolute', top: 12, left: 12, right: 12, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 },
  wideControls: { position: 'absolute', top: 16, left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 8 },
  halfBottom: { position: 'absolute', left: 10, right: 10, bottom: 10, alignItems: 'stretch' },
});
