import { useEffect, useRef } from 'react';
import { Animated, Easing, StyleSheet, View } from 'react-native';
import { colors, fonts } from '../../theme';
import { nativeDriver, prefersReducedMotion } from '../motion';

export type TileTone = 'normal' | 'good' | 'timeout';

/**
 * Row of letter tiles. Hidden letters are dark slots; a letter that appears flips in with a
 * short glow. When the word is solved every tile turns green and they all swell together, just
 * enough that neighbours never touch.
 */
export function Tiles({ letters, tone = 'normal', width, maxSize = 56, glow = colors.p1 }: {
  letters: (string | null)[]; tone?: TileTone; width: number; maxSize?: number; glow?: string;
}) {
  const gap = letters.length > 9 ? 4 : 6;
  const size = Math.max(22, Math.min(maxSize, Math.floor((width - gap * (letters.length - 1)) / letters.length)));
  return (
    <View style={[styles.row, { gap }]} accessible accessibilityLabel={letters.map((l) => l ?? '_').join(' ')}>
      {letters.map((l, i) => <Tile key={i} letter={l} tone={tone} size={size} glow={glow} swell={1 + Math.min(0.08, (gap - 2) / size)} />)}
    </View>
  );
}

function Tile({ letter, tone, size, glow, swell }: { letter: string | null; tone: TileTone; size: number; glow: string; swell: number }) {
  const flip = useRef(new Animated.Value(letter ? 1 : 0)).current;
  const pop = useRef(new Animated.Value(1)).current;
  const shown = !!letter;
  useEffect(() => {
    if (!shown) { flip.setValue(0); return; }
    // Letters still hidden when the word is solved appear at once: only the swell plays.
    if (prefersReducedMotion() || tone === 'good') { flip.setValue(1); return; }
    Animated.timing(flip, { toValue: 1, duration: 180, useNativeDriver: nativeDriver }).start();
  }, [shown, tone, flip]);
  useEffect(() => {
    if (tone !== 'good' || prefersReducedMotion()) return;
    Animated.sequence([
      Animated.timing(pop, { toValue: swell, duration: 80, easing: Easing.out(Easing.quad), useNativeDriver: nativeDriver }),
      Animated.timing(pop, { toValue: 1, duration: 140, easing: Easing.inOut(Easing.quad), useNativeDriver: nativeDriver }),
    ]).start();
  }, [tone, swell, pop]);

  const h = Math.round(size * 1.22);
  if (!shown) return <View style={[styles.slot, { width: size, height: h, borderRadius: size * 0.2 }]} />;
  // Solved: light-on-dark green (never dark letters on a bright fill).
  const bg = tone === 'good' ? '#174A33' : tone === 'timeout' ? colors.panelHigh : colors.tile;
  const fg = tone === 'good' ? colors.good : tone === 'timeout' ? colors.soft : colors.tileInk;
  return (
    <Animated.View style={[styles.tile, {
      width: size, height: h, borderRadius: size * 0.2, backgroundColor: bg, borderWidth: tone === 'good' ? 2 : 0, borderColor: colors.good,
      shadowColor: glow, shadowOpacity: flip.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 0.6, 0] }) as unknown as number, shadowRadius: 14,
      transform: [{ perspective: 400 }, { rotateX: flip.interpolate({ inputRange: [0, 1], outputRange: ['90deg', '0deg'] }) }, { scale: pop }],
    }]}>
      <Animated.Text style={[styles.letter, { fontSize: size * 0.6, color: fg }]}>{letter!.toUpperCase()}</Animated.Text>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'center' },
  slot: { backgroundColor: colors.cellEmpty, borderWidth: 1, borderColor: colors.cellEmptyLine },
  tile: { alignItems: 'center', justifyContent: 'center' },
  letter: { fontFamily: fonts.display, includeFontPadding: false },
});
