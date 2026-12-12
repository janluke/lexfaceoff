import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';
import { useTranslation } from 'react-i18next';
import { ACCEPT_MS, liveRatingWindow, type MatchServerMsg } from '@lexfaceoff/game-core';
import { Button, Monogram, Muted, Notice, Screen, ScreenHeader } from '../components/ui';
import { nativeDriver, prefersReducedMotion } from '../components/motion';
import { FixedDigits } from '../components/FixedDigits';
import { colors, fonts, PLAYER_COLORS, space } from '../theme';
import { searchOpponent, type Search } from '../game/duels';
import { playSound } from '../sound';

type Phase =
  | { kind: 'searching'; since: number; notice?: 'requeued' | 'busy' }
  | { kind: 'found'; opponent: { name: string; rating: number }; deadline: number; accepted: boolean; theyAccepted: boolean }
  | { kind: 'expired' }
  | { kind: 'error'; code: 'unauthorized' | 'disconnected' };

/**
 * "Avversario casuale, in diretta": searches among the players online now, proposes an opponent
 * of similar level and gives both 10 seconds to accept; then the duel starts in its own room
 * (no video, it doesn't count for the level).
 */
export function LiveSearchScreen({ name, rating, onRoom, onBack }: {
  name: string;
  rating: number | null;
  /** Both accepted: join the duel room with this code. */
  onRoom: (code: string) => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const [phase, setPhase] = useState<Phase>({ kind: 'searching', since: Date.now() });
  const [attempt, setAttempt] = useState(0);
  const search = useRef<Search | null>(null);
  const offset = useRef(0);
  // Kept in a ref so a new callback from the parent doesn't restart the search.
  const roomRef = useRef(onRoom);
  roomRef.current = onRoom;

  useEffect(() => {
    const s = searchOpponent({
      onMessage(msg: MatchServerMsg, off) {
        offset.current = off;
        if (msg.t === 'searching') setPhase({ kind: 'searching', since: msg.since - off });
        else if (msg.t === 'found') {
          playSound('found');
          setPhase({ kind: 'found', opponent: msg.opponent, deadline: msg.deadline - (msg.serverNow - Date.now()), accepted: false, theyAccepted: false });
        } else if (msg.t === 'opponent-accepted') setPhase((p) => (p.kind === 'found' ? { ...p, theyAccepted: true } : p));
        else if (msg.t === 'requeued') setPhase((p) => ({ kind: 'searching', since: p.kind === 'searching' ? p.since : Date.now(), notice: 'requeued' }));
        else if (msg.t === 'expired') setPhase({ kind: 'expired' });
        else if (msg.t === 'start') roomRef.current(msg.code);
        else if (msg.t === 'error' && msg.code === 'busy') setPhase({ kind: 'searching', since: Date.now(), notice: 'busy' });
      },
      onError: (code) => setPhase({ kind: 'error', code }),
    });
    search.current = s;
    return () => s.cancel();
  }, [attempt]);

  const leave = () => {
    search.current?.cancel();
    onBack();
  };

  return (
    <Screen scroll={false} footer={
      phase.kind === 'found' ? (
        <View style={styles.actions}>
          <Button label={t('arena.decline')} variant="ghost" style={{ flex: 1 }} disabled={phase.accepted}
            onPress={() => { search.current?.decline(); onBack(); }} />
          <Button label={phase.accepted ? t('arena.waitingThem', { name: phase.opponent.name }) : t('arena.accept')} variant="primary" size="lg"
            style={{ flex: 2 }} disabled={phase.accepted}
            onPress={() => { search.current?.accept(); setPhase({ ...phase, accepted: true }); }} />
        </View>
      ) : phase.kind === 'searching' ? (
        <Button label={t('arena.cancel')} variant="ghost" onPress={leave} />
      ) : (
        <View style={{ gap: space.sm }}>
          <Button label={t('arena.searchAgain')} variant="primary" size="lg"
            onPress={() => { setPhase({ kind: 'searching', since: Date.now() }); setAttempt((a) => a + 1); }} />
          <Button label={t('common.back')} variant="ghost" onPress={onBack} />
        </View>
      )
    }>
      <ScreenHeader title={t('arena.title')} onBack={leave} />
      <View style={styles.center}>
        {phase.kind === 'searching' && <Searching name={name} rating={rating} since={phase.since} notice={phase.notice} />}
        {phase.kind === 'found' && <Found me={{ name, rating }} phase={phase} />}
        {phase.kind === 'expired' && (
          <View style={styles.message}>
            <Text style={styles.big}>{t('arena.expired')}</Text>
            <Muted style={{ textAlign: 'center' }}>{t('arena.expiredSub')}</Muted>
          </View>
        )}
        {phase.kind === 'error' && <Notice tone="error">{t(`arena.error.${phase.code}`)}</Notice>}
      </View>
    </Screen>
  );
}

function Searching({ name, rating, since, notice }: { name: string; rating: number | null; since: number; notice?: 'requeued' | 'busy' }) {
  const { t } = useTranslation();
  const now = useNow(1000);
  const waited = Math.max(0, now - since);
  const window = liveRatingWindow(waited);
  const s = Math.floor(waited / 1000);
  return (
    <View style={styles.message}>
      <Ripples>
        <Monogram name={name || '?'} size={84} color={PLAYER_COLORS[0]} />
      </Ripples>
      <Text style={styles.big} accessibilityLiveRegion="polite">{t('arena.searching')}</Text>
      <Muted style={{ textAlign: 'center', fontVariant: ['tabular-nums'] }}>
        {rating !== null
          ? t('arena.range', { from: Math.max(0, rating - window), to: rating + window, time: `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` })
          : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`}
      </Muted>
      {notice && <Notice>{t(`arena.notice.${notice}`)}</Notice>}
    </View>
  );
}

function Found({ me, phase }: { me: { name: string; rating: number | null }; phase: Extract<Phase, { kind: 'found' }> }) {
  const { t } = useTranslation();
  const pop = useRef(new Animated.Value(prefersReducedMotion() ? 1 : 0.7)).current;
  useEffect(() => {
    Animated.spring(pop, { toValue: 1, useNativeDriver: nativeDriver, speed: 14, bounciness: 12 }).start();
  }, [pop]);
  const now = useNow(200);
  const left = Math.max(0, phase.deadline - now);
  const secs = Math.ceil(left / 1000);
  return (
    <Animated.View style={[styles.message, { opacity: pop.interpolate({ inputRange: [0.7, 1], outputRange: [0, 1] }), transform: [{ scale: pop }] }]}>
      <Text style={styles.big} accessibilityRole="header">{t('arena.found')}</Text>
      <View style={styles.vs}>
        <Player name={me.name} rating={me.rating} color={PLAYER_COLORS[0]} />
        <Text style={styles.vsText}>VS</Text>
        <Player name={phase.opponent.name} rating={phase.opponent.rating} color={PLAYER_COLORS[1]} accepted={phase.theyAccepted} />
      </View>
      <Muted style={{ textAlign: 'center' }}>{t('arena.noLevel')}</Muted>
      <CountdownRing fraction={left / ACCEPT_MS} label={String(secs)} />
      <Text style={styles.hint} accessibilityLiveRegion="polite">
        {phase.accepted ? t('arena.waitingThemLong', { name: phase.opponent.name }) : t('arena.acceptWithin', { count: secs })}
      </Text>
    </Animated.View>
  );
}

function Player({ name, rating, color, accepted }: { name: string; rating: number | null; color: string; accepted?: boolean }) {
  const { t } = useTranslation();
  return (
    <View style={styles.player}>
      <Monogram name={name || '?'} size={64} color={color} />
      <Text style={styles.playerName} numberOfLines={1}>{name}</Text>
      <Muted style={{ fontSize: 13 }}>{rating !== null ? t('duels.levelShort', { rating }) : ''}</Muted>
      {accepted && <Text style={styles.accepted}>{t('arena.theyAccepted')}</Text>}
    </View>
  );
}

const RING = 56;
const STROKE = 5;
const CIRC = 2 * Math.PI * (RING / 2 - STROKE);

/** Ring that empties as the time to accept runs out; red in the last three seconds. */
function CountdownRing({ fraction, label }: { fraction: number; label: string }) {
  const low = fraction <= 0.3;
  return (
    <View style={{ width: RING, height: RING, alignItems: 'center', justifyContent: 'center' }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
        <Circle cx={RING / 2} cy={RING / 2} r={RING / 2 - STROKE} stroke={colors.line} strokeWidth={STROKE} fill="none" />
        <Circle cx={RING / 2} cy={RING / 2} r={RING / 2 - STROKE} stroke={low ? colors.bad : colors.accentLine} strokeWidth={STROKE} fill="none"
          strokeDasharray={`${CIRC} ${CIRC}`} strokeDashoffset={CIRC * (1 - Math.max(0, Math.min(1, fraction)))} strokeLinecap="round"
          transform={`rotate(-90 ${RING / 2} ${RING / 2})`} />
      </Svg>
      <FixedDigits text={label} fontSize={20} style={[styles.ringText, low && { color: colors.bad }]} />
    </View>
  );
}

/** Three rings widening around the avatar while searching (static with reduced motion). */
function Ripples({ children }: { children: React.ReactNode }) {
  const rings = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const loops = rings.map((v, i) => Animated.loop(Animated.sequence([
      Animated.delay(i * 800),
      Animated.timing(v, { toValue: 1, duration: 2400, easing: Easing.out(Easing.quad), useNativeDriver: nativeDriver }),
      Animated.timing(v, { toValue: 0, duration: 0, useNativeDriver: nativeDriver }),
    ])));
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [rings]);
  return (
    <View style={styles.ripples}>
      {rings.map((v, i) => (
        <Animated.View key={i} pointerEvents="none" style={[styles.ring, {
          opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0.7, 0] }),
          transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1.6] }) }],
        }]} />
      ))}
      {children}
    </View>
  );
}

function useNow(every: number) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), every);
    return () => clearInterval(id);
  }, [every]);
  return now;
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center' },
  message: { alignItems: 'center', gap: space.lg },
  big: { color: colors.text, fontFamily: fonts.display, fontSize: 24, textAlign: 'center' },
  hint: { color: colors.soft, fontFamily: fonts.bodyMedium, fontSize: 15, textAlign: 'center' },
  actions: { flexDirection: 'row', gap: space.md },
  vs: { flexDirection: 'row', alignItems: 'center', gap: space.lg },
  vsText: { color: colors.muted, fontFamily: fonts.displayHeavy, fontSize: 20 },
  player: { alignItems: 'center', gap: 6, width: 120 },
  playerName: { color: colors.text, fontFamily: fonts.displaySemi, fontSize: 17, maxWidth: 120 },
  accepted: { color: colors.good, fontFamily: fonts.bodySemi, fontSize: 13 },
  ringText: { color: colors.text, fontFamily: fonts.display },
  ripples: { width: 200, height: 200, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', width: 140, height: 140, borderRadius: 70, borderWidth: 2, borderColor: colors.accentLine },
});
