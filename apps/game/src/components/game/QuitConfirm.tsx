import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Button } from '../ui';
import { nativeDriver, prefersReducedMotion } from '../motion';
import { colors, fonts, overlay, radius, space } from '../../theme';

/**
 * "Abbandonare la partita?" after a back press (browser, mouse, Android, TV remote) during a
 * match. The clock keeps running, so it is not a way to pause. While it is open the physical
 * keyboard doesn't type into the match; Escape keeps playing.
 */
export function QuitConfirm({ visible, onStay, onQuit }: { visible: boolean; onStay: () => void; onQuit: () => void }) {
  const { t } = useTranslation();
  const a = useRef(new Animated.Value(0)).current;
  // Stays mounted while fading out, then leaves the page (and the screen reader's reach).
  const [mounted, setMounted] = useState(visible);
  useEffect(() => {
    if (visible) setMounted(true);
    Animated.timing(a, {
      toValue: visible ? 1 : 0, duration: prefersReducedMotion() ? 0 : 160, easing: Easing.out(Easing.quad), useNativeDriver: nativeDriver,
    }).start(({ finished }) => { if (finished && !visible) setMounted(false); });
  }, [visible, a]);

  useEffect(() => {
    if (!visible || Platform.OS !== 'web') return;
    // Capture phase: runs before the match's own key handler and stops it.
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onStay();
      if (e.key !== 'Tab' && e.key !== 'Enter' && e.key !== ' ') { e.stopPropagation(); e.preventDefault(); }
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [visible, onStay]);

  if (!mounted) return null;
  return (
    <Animated.View pointerEvents={visible ? 'auto' : 'none'} style={[s.backdrop, { opacity: a }]}>
      <Animated.View accessibilityViewIsModal accessibilityRole="alert" style={[s.dialog, {
        transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }],
      }]}>
        <Text style={s.title}>{t('game.quitConfirm.title')}</Text>
        <Text style={s.text}>{t('game.quitConfirm.text')}</Text>
        <View style={s.actions}>
          <Button label={t('game.quitConfirm.quit')} variant="secondary" style={{ flex: 1 }} onPress={onQuit} />
          <Button label={t('game.quitConfirm.stay')} variant="primary" style={{ flex: 1 }} onPress={onStay} />
        </View>
      </Animated.View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill, backgroundColor: overlay.scrim, justifyContent: 'center', alignItems: 'center',
    padding: space.lg, zIndex: 50, ...overlay.blur,
  },
  dialog: {
    width: '100%', maxWidth: 400, backgroundColor: colors.panelHigh, borderColor: overlay.rim, borderWidth: 1,
    borderRadius: radius.xl, padding: space.xl, gap: space.md, ...overlay.shadow,
  },
  title: { color: colors.text, fontFamily: fonts.display, fontSize: 20 },
  text: { color: colors.soft, fontFamily: fonts.body, fontSize: 15, lineHeight: 21 },
  actions: { flexDirection: 'row', gap: space.sm, marginTop: space.sm },
});
