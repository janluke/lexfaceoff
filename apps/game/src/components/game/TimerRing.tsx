import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { colors, fonts } from '../../theme';
import { nativeDriver, prefersReducedMotion } from '../motion';

/** Width of the hundredths tab outside the ring, as a share of the ring's size. */
const TAB_OUT = 0.72;

/** Total width of a TimerRing of this size: the ring plus the hundredths tab on its right. */
export function timerWidth(size: number): number {
  return size + Math.round(size * TAB_OUT);
}

/**
 * Ring that empties continuously with only the seconds inside, as big as the ring allows; the
 * hundredths sit in a tab that comes out of the ring's right side (as on the TV show). Under 10 s
 * ring and digits turn red and the seconds pulse each second. While `running`, the time counts down
 * on its own every frame from the last `ms` received, so the hundredths flow without redrawing the
 * whole screen.
 */
export function TimerRing({ ms: msProp, running = false, total, color, size = 150, stroke = 10, active = true, markMs }: {
  ms: number; running?: boolean; total: number; color: string; size?: number; stroke?: number; active?: boolean;
  /** A notch across the ring at this time (duel: time left at the last solved word). */
  markMs?: number | null;
}) {
  const ms = useLiveMs(msProp, running);
  const r = (size - stroke) / 2;
  const circ = 2 * Math.PI * r;
  const frac = Math.max(0, Math.min(1, ms / total));
  const secs = Math.floor(ms / 1000);
  const hundredths = String(Math.floor((ms % 1000) / 10)).padStart(2, '0');
  const low = active && ms > 0 && ms < 10_000;
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!low || prefersReducedMotion()) return;
    pulse.setValue(1.12);
    Animated.spring(pulse, { toValue: 1, useNativeDriver: nativeDriver, speed: 14, bounciness: 8 }).start();
  }, [secs, low, pulse]);
  const ringColor = low ? colors.bad : color;
  const tabH = Math.round(size * 0.5);
  const tabOut = Math.round(size * TAB_OUT);
  return (
    <View style={{ width: timerWidth(size), height: size }} accessibilityRole="timer" accessibilityLabel={`${Math.ceil(ms / 1000)} s`}>
      <View style={[styles.tab, { left: size / 2, top: (size - tabH) / 2, width: size / 2 + tabOut, height: tabH,
        borderTopRightRadius: tabH / 2, borderBottomRightRadius: tabH / 2, paddingRight: Math.round(tabH * 0.34) }]}>
        <Text style={[styles.num, styles.small, { fontSize: Math.round(size * 0.27), color: low ? colors.bad : colors.soft }]}>.{hundredths}</Text>
      </View>
      <Svg width={size} height={size} style={{ position: 'absolute', left: 0, top: 0, transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={size / 2 - 1} fill={colors.clockFace} />
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.line} strokeWidth={stroke} fill="none" />
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={ringColor} strokeWidth={stroke} fill="none" strokeLinecap="round"
          strokeDasharray={`${circ} ${circ}`} strokeDashoffset={circ * (1 - frac)} opacity={active ? 1 : 0.55} />
        {markMs != null && (() => {
          const a = 2 * Math.PI * Math.max(0, Math.min(1, markMs / total));
          const [r1, r2] = [r - stroke / 2 - 2, r + stroke / 2];
          const c = size / 2;
          return <Line x1={c + r1 * Math.cos(a)} y1={c + r1 * Math.sin(a)} x2={c + r2 * Math.cos(a)} y2={c + r2 * Math.sin(a)}
            stroke={colors.white} strokeWidth={2.5} strokeLinecap="round" />;
        })()}
      </Svg>
      <View style={[styles.center, { position: 'absolute', left: 0, top: 0, width: size, height: size }]}>
        <Animated.View style={{ transform: [{ scale: pulse }] }}>
          <Text style={[styles.num, styles.secs, { fontSize: Math.round(size * (secs >= 10 ? 0.5 : 0.56)), color: low ? colors.bad : colors.text }]}>{secs}</Text>
        </Animated.View>
      </View>
    </View>
  );
}

/** `ms` as received, minus the time since it was received while the clock runs. */
function useLiveMs(ms: number, running: boolean): number {
  const anchor = useRef({ ms, at: Date.now() });
  if (anchor.current.ms !== ms) anchor.current = { ms, at: Date.now() };
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!running) return;
    let id = 0;
    const loop = () => { setTick((n) => n + 1); id = requestAnimationFrame(loop); };
    id = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(id);
  }, [running]);
  if (!running) return ms;
  return Math.max(0, anchor.current.ms - (Date.now() - anchor.current.at));
}

const styles = StyleSheet.create({
  secs: { letterSpacing: -0.5 },
  small: { fontFamily: fonts.clockSmall },
  tab: {
    position: 'absolute', flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end',
    backgroundColor: colors.clockFace, borderWidth: 1.5, borderLeftWidth: 0, borderColor: colors.line,
  },
  center: { alignItems: 'center', justifyContent: 'center' },
  num: { fontFamily: fonts.clock, fontVariant: ['tabular-nums'], lineHeight: undefined, includeFontPadding: false },
});
