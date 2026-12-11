import { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { colors, fonts } from '../../theme';
import { nativeDriver, prefersReducedMotion, shake } from '../motion';

/**
 * A wrong spoken word: big, red, shaking, then it fades. The slot keeps its height so nothing
 * moves when the word appears or disappears.
 */
export function HeardWord({ text, nonce, size = 32 }: { text: string; nonce: number; size?: number }) {
  const opacity = useRef(new Animated.Value(0)).current;
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!text) { opacity.setValue(0); return; }
    opacity.setValue(1);
    shake(x, 10);
    const fade = Animated.timing(opacity, { toValue: 0, duration: 400, delay: 1800, useNativeDriver: nativeDriver });
    fade.start();
    return () => fade.stop();
  }, [text, nonce, opacity, x]);
  return (
    <View style={{ height: size + 12, justifyContent: 'center', alignItems: 'center' }} accessibilityLiveRegion="assertive">
      <Animated.Text numberOfLines={1} style={[styles.heard, { fontSize: size, opacity, transform: [{ translateX: x }] }]}>
        {text.toUpperCase()}
      </Animated.Text>
    </View>
  );
}

/** Letters typed so far, in the active player's colour, with a blinking caret. Fixed-height slot. */
export function TypedText({ text, color, size = 28, wrong, nonce }: { text: string; color: string; size?: number; wrong?: boolean; nonce?: number }) {
  const caret = useRef(new Animated.Value(1)).current;
  const x = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(caret, { toValue: 0, duration: 0, delay: 500, useNativeDriver: nativeDriver }),
      Animated.timing(caret, { toValue: 1, duration: 0, delay: 500, useNativeDriver: nativeDriver }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [caret]);
  useEffect(() => { if (wrong) shake(x, 8); }, [wrong, nonce, x]);
  const c = wrong ? colors.bad : color;
  return (
    <View style={{ height: size + 12, justifyContent: 'center', alignItems: 'center' }}>
      {!!text && (
        <Animated.View style={[styles.typedRow, { transform: [{ translateX: x }] }]}>
          <Text style={[styles.typed, { fontSize: size, color: c }]}>{text.toUpperCase()}</Text>
          <Animated.View style={{ width: 2, height: size, backgroundColor: c, opacity: caret }} />
        </Animated.View>
      )}
    </View>
  );
}

/** "Ti ascolto…" with moving bars, or the voice status when it is not listening. */
export function VoicePill({ status, color }: { status: 'listening' | 'paused' | 'loading' | 'error'; color: string; }) {
  const { t } = useTranslation();
  const label = status === 'listening' ? t('game.listening') : status === 'loading' ? t('game.voiceLoading') : status === 'error' ? t('game.voiceUnavailable') : t('game.listeningPaused');
  return (
    <View style={styles.pill} accessibilityLiveRegion="polite">
      <Bars active={status === 'listening'} color={status === 'error' ? colors.bad : color} />
      <Text style={[styles.pillText, status === 'error' && { color: colors.bad }]}>{label}</Text>
    </View>
  );
}

function Bars({ active, color }: { active: boolean; color: string }) {
  const vals = useRef([0, 1, 2, 3].map(() => new Animated.Value(0.35))).current;
  useEffect(() => {
    if (!active || prefersReducedMotion()) { vals.forEach((v) => v.setValue(0.35)); return; }
    const loops = vals.map((v, i) => Animated.loop(Animated.sequence([
      Animated.delay(i * 120),
      Animated.timing(v, { toValue: 1, duration: 380, useNativeDriver: nativeDriver }),
      Animated.timing(v, { toValue: 0.35, duration: 380, useNativeDriver: nativeDriver }),
    ])));
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [active, vals]);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 3, height: 18 }}>
      {vals.map((v, i) => <Animated.View key={i} style={{ width: 3, height: 18, borderRadius: 2, backgroundColor: color, transform: [{ scaleY: v }] }} />)}
    </View>
  );
}

const styles = StyleSheet.create({
  heard: { color: colors.bad, fontFamily: fonts.displayHeavy, letterSpacing: 2, textShadowColor: colors.bg, textShadowRadius: 10 },
  typedRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  typed: { fontFamily: fonts.displayHeavy, letterSpacing: 3, textShadowColor: colors.bg, textShadowRadius: 10 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 40, paddingHorizontal: 14, borderRadius: 20, backgroundColor: colors.panel, alignSelf: 'center' },
  pillText: { color: colors.soft, fontFamily: fonts.body, fontSize: 14 },
});
