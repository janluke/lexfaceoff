import { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line } from 'react-native-svg';
import { colors, fonts } from '../../theme';
import { nativeDriver, prefersReducedMotion } from '../motion';
import { FixedDigits } from '../FixedDigits';

/**
 * Ring that empties continuously, with seconds and smaller hundredths; under 10 s it turns red and
 * the number pulses each second. While `running`, the time counts down on its own every frame from
 * the last `ms` received, so the hundredths flow without redrawing the whole screen.
 */
export function TimerRing({ ms: msProp, running = false, total, color, size = 150, stroke = 10, active = true, caption, markMs }: {
  ms: number; running?: boolean; total: number; color: string; size?: number; stroke?: number; active?: boolean; caption?: string;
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
  return (
    <View style={{ width: size, height: size }} accessibilityRole="timer" accessibilityLabel={`${Math.ceil(ms / 1000)} s`}>
      <Svg width={size} height={size} style={{ transform: [{ rotate: '-90deg' }] }}>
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
      <View style={[StyleSheet.absoluteFill, styles.center]}>
        <Animated.View style={[styles.digits, { transform: [{ scale: pulse }] }]}>
          <FixedDigits text={String(secs)} fontSize={size * (size < 100 ? 0.29 : 0.32)} style={[styles.num, { color: low ? colors.bad : colors.text }]} />
          <FixedDigits text={`,${hundredths}`} fontSize={Math.max(10, size * (size < 100 ? 0.14 : 0.15))} style={[styles.num, styles.small, { color: low ? colors.bad : colors.soft }]} />
        </Animated.View>
        {!!caption && <Text style={styles.caption}>{caption}</Text>}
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
  digits: { flexDirection: 'row', alignItems: 'baseline' },
  small: { fontFamily: fonts.display },
  center: { alignItems: 'center', justifyContent: 'center' },
  num: { fontFamily: fonts.displayHeavy, lineHeight: undefined, includeFontPadding: false },
  caption: { color: colors.muted, fontFamily: fonts.body, fontSize: 12, marginTop: 2 },
});
