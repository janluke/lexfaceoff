import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { playerScore, type MatchState, type RedactedMatch } from '@lexfaceoff/game-core';
import { Button, Checkbox } from '../ui';
import { nativeDriver, prefersReducedMotion } from '../motion';
import { colors, fonts, overlay, PLAYER_COLORS, radius, space } from '../../theme';
import { loadHideExtraWordRule, saveHideExtraWordRule } from '../../storage';

/**
 * Duel: who started ran out of time on equal words, and the other player gets one more word.
 * The match is stopped (phase `hold`) before that word and its clue appear, and this explains
 * the rule. Whoever plays the word continues; the other player just reads it. "Non mostrare di
 * nuovo" skips it on this device: the player who continues then does so straight away.
 */
export function ExtraWordRule({ state, local, onContinue }: { state: MatchState | RedactedMatch; local: number[]; onContinue: () => void }) {
  const { t } = useTranslation();
  const holding = state.phase === 'hold';
  const player = state.active;
  const canContinue = holding && local.includes(player);
  const [hide, setHide] = useState<boolean | null>(null);
  const [dontShow, setDontShow] = useState(false);
  useEffect(() => { void loadHideExtraWordRule().then(setHide); }, []);

  // Already hidden on this device: continue at once (only who plays the extra word can).
  const skipped = useRef(false);
  useEffect(() => {
    if (!holding) { skipped.current = false; return; }
    if (hide && canContinue && !skipped.current) { skipped.current = true; onContinue(); }
  }, [holding, hide, canContinue, onContinue]);

  const visible = holding && hide === false;
  const proceed = () => {
    if (dontShow) { void saveHideExtraWordRule(true); setHide(true); }
    onContinue();
  };
  const close = () => {
    // The other player has nothing to confirm: ticking the box is enough to remember it.
    if (dontShow) void saveHideExtraWordRule(true);
  };
  useEffect(() => { if (!holding) close(); }, [holding]); // eslint-disable-line react-hooks/exhaustive-deps

  const a = useRef(new Animated.Value(0)).current;
  const [mounted, setMounted] = useState(visible);
  useEffect(() => {
    if (visible) setMounted(true);
    Animated.timing(a, {
      toValue: visible ? 1 : 0, duration: prefersReducedMotion() ? 0 : 160, easing: Easing.out(Easing.quad), useNativeDriver: nativeDriver,
    }).start(({ finished }) => { if (finished && !visible) setMounted(false); });
  }, [visible, a]);

  // Enter continues; while it is open the physical keyboard doesn't reach the match.
  const proceedRef = useRef(proceed);
  proceedRef.current = proceed;
  useEffect(() => {
    if (!visible || Platform.OS !== 'web') return;
    const h = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && canContinue) { e.preventDefault(); proceedRef.current(); }
      if (e.key !== 'Tab' && e.key !== ' ') e.stopPropagation();
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [visible, canContinue]);

  if (!mounted) return null;
  const name = state.players[player]!.name;
  const first = state.players[1 - player]!.name;
  const nothingSolved = state.players.every((p) => playerScore(p).solved === 0);
  // Degenerate: both gave their last answer with exactly the same time left.
  const tied = state.players[0]!.lastSolveRemainingMs === state.players[1]!.lastSolveRemainingMs;
  return (
    <Animated.View pointerEvents={visible ? 'auto' : 'none'} style={[s.backdrop, { opacity: a }]}>
      <Animated.View accessibilityViewIsModal accessibilityRole="alert" style={[s.dialog, {
        borderTopColor: PLAYER_COLORS[player], transform: [{ scale: a.interpolate({ inputRange: [0, 1], outputRange: [0.96, 1] }) }],
      }]}>
        <Text style={s.title}>{t('game.extraWord.title', { name })}</Text>
        <Text style={s.text}>{t(nothingSolved ? 'game.extraWord.textNone' : tied ? 'game.extraWord.textTie' : 'game.extraWord.text', { name, first })}</Text>
        <Checkbox value={dontShow} onChange={setDontShow} label={t('game.extraWord.dontShow')} />
        {canContinue
          ? <Button label={t('game.extraWord.continue')} variant="primary" onPress={proceed} style={{ marginTop: space.sm }} />
          : <Text style={s.wait}>{t('game.extraWord.waiting', { name })}</Text>}
      </Animated.View>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFill, backgroundColor: overlay.scrim, justifyContent: 'center', alignItems: 'center',
    padding: space.lg, zIndex: 40, ...overlay.blur,
  },
  dialog: {
    width: '100%', maxWidth: 420, backgroundColor: colors.panelHigh, borderColor: overlay.rim, borderWidth: 1, borderTopWidth: 3,
    borderRadius: radius.xl, padding: space.xl, gap: space.md, ...overlay.shadow,
  },
  title: { color: colors.text, fontFamily: fonts.display, fontSize: 20 },
  text: { color: colors.soft, fontFamily: fonts.body, fontSize: 15, lineHeight: 21 },
  wait: { color: colors.muted, fontFamily: fonts.body, fontSize: 14, textAlign: 'center', marginTop: space.sm },
});
