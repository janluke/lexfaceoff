import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Check, X } from 'lucide-react-native';
import { quizzesByShortIds } from '@lexfaceoff/quiz-data';
import type { EntryWord } from '@lexfaceoff/game-core';
import { Button, Card, Label, Monogram, Muted, Notice, Screen, ScreenHeader } from '../components/ui';
import { prefersReducedMotion } from '../components/motion';
import { colors, fonts, PLAYER_COLORS, space } from '../theme';
import { getDuel, type DuelDetail } from '../game/duels';
import { signed } from './RandomOpponentSection';

const secs = (ms: number) => (ms / 1000).toFixed(1).replace('.', ',');

/**
 * Result of a duel in differita: right after your game (the opponent may not have played yet)
 * or from "Concluse". Shows both scores, the level change and the words side by side.
 */
export function DuelResultScreen({ id, name, saving, saveError, onAgain, onMatches, onHome }: {
  id: string;
  name: string;
  /** Your result is still being sent (right after the game). */
  saving?: boolean;
  saveError?: string | null;
  /** "Rivincita" with a friend, "Gioca ancora" with a random opponent. */
  onAgain?: (d: DuelDetail) => void;
  onMatches: () => void;
  onHome: () => void;
}) {
  const { t } = useTranslation();
  const [d, setD] = useState<DuelDetail | null>(null);
  const [error, setError] = useState(false);
  const open = useRef(true);
  const load = useCallback(() => getDuel(id).then((x) => { open.current = x.status === 'open'; setD(x); }, () => setError(true)), [id]);

  useEffect(() => {
    if (saving) return;
    void load();
    // While waiting for the opponent, check now and then: the result appears as soon as they play.
    const timer = setInterval(() => open.current && void load(), 15_000);
    return () => clearInterval(timer);
  }, [saving, load]);

  const words = useMemo(() => {
    if (!d?.quizIds) return [];
    const quizzes = quizzesByShortIds(d.quizIds);
    const byId = new Map(d.quizIds.map((q, i) => [q, quizzes[i]]));
    const n = Math.max(d.myWords?.length ?? 0, d.theirWords?.length ?? 0);
    return Array.from({ length: n }, (_, i) => {
      const mine = d.myWords?.[i];
      const theirs = d.theirWords?.[i];
      const q = byId.get(mine?.q ?? theirs?.q ?? '');
      return { key: i, word: q?.word ?? '', mine, theirs };
    });
  }, [d]);

  const done = d?.status === 'finished';
  const headline = !d ? '' : done && d.them?.abandoned && d.outcome === 'win' ? t('duels.result.abandonedWin')
    : done && d.me?.abandoned && d.outcome === 'loss' ? t('duels.result.abandonedLoss')
      : done && d.outcome ? t(`duels.result.${d.outcome}`)
    : d.status === 'cancelled' ? t('duels.result.discarded')
    : d.status === 'declined' ? t('duels.declined') : d.status === 'expired' ? t('duels.expired')
      : d.opponent ? t('duels.result.waiting', { name: d.opponent.name }) : t('duels.result.searching');

  return (
    <Screen footer={
      <View style={{ gap: space.sm }}>
        {onAgain && d && <Button label={t(d.kind === 'friend' ? 'duels.rematch' : 'duels.again')} variant="primary" size="lg" onPress={() => onAgain(d)} />}
        <View style={{ flexDirection: 'row', gap: space.sm }}>
          <Button label={t('duels.matches')} style={{ flex: 1 }} onPress={onMatches} />
          <Button label={t('results.home')} variant="ghost" style={{ flex: 1 }} onPress={onHome} />
        </View>
      </View>
    }>
      <ScreenHeader title={t('duels.resultTitle')} />
      {saveError && <Notice tone="error">{t('duels.saveError')}</Notice>}
      {(saving || (!d && !error)) && <ActivityIndicator color={colors.accentText} style={{ marginTop: space.xl }} />}
      {error && <Notice tone="error">{t('duels.loadError')}</Notice>}
      {d && (
        <>
          <Text style={styles.headline} accessibilityRole="header" accessibilityLiveRegion="polite">{headline}</Text>
          <View style={styles.scores}>
            <ScoreBox name={name} solved={d.me?.solved} tiebreakMs={d.me?.tiebreakMs} abandoned={d.me?.abandoned} color={PLAYER_COLORS[0]} />
            <ScoreBox name={d.opponent?.name ?? '?'} solved={d.them?.solved} tiebreakMs={d.them?.tiebreakMs} abandoned={d.them?.abandoned} color={PLAYER_COLORS[1]} />
          </View>
          {done && d.delta !== null ? <LevelChange delta={d.delta} rating={d.rating.rating} />
            : d.status === 'open' ? <Muted style={{ textAlign: 'center' }}>{t('duels.result.later')}</Muted> : null}
          {words.length > 0 && (
            <>
              <Label>{t('duels.words')}</Label>
              <Card style={{ gap: 2, paddingVertical: space.sm }}>
                {words.map((w) => (
                  <View key={w.key} style={styles.wordRow}>
                    <Mark w={w.mine} />
                    <Text style={styles.word} numberOfLines={1}>{w.word.toUpperCase()}</Text>
                    {d.theirWords && <Mark w={w.theirs} right />}
                  </View>
                ))}
              </Card>
            </>
          )}
        </>
      )}
    </Screen>
  );
}

function ScoreBox({ name, solved, tiebreakMs, abandoned, color }: {
  name: string; solved?: number; tiebreakMs?: number; abandoned?: boolean; color: string;
}) {
  const { t } = useTranslation();
  return (
    <View style={styles.scoreBox}>
      <Monogram name={name || '?'} size={48} color={color} />
      <Text style={[styles.scoreName, { color }]} numberOfLines={1}>{name}</Text>
      <Text style={styles.big}>{solved ?? '—'}</Text>
      <Muted style={{ fontSize: 12, textAlign: 'center' }}>
        {solved === undefined ? t('duels.notPlayed') : abandoned ? t('duels.abandoned') : solved > 0 ? t('duels.tiebreak', { s: secs(tiebreakMs ?? 0) }) : ' '}
      </Muted>
    </View>
  );
}

/** "+16 · livello 1256", counting up from zero. */
function LevelChange({ delta, rating }: { delta: number; rating: number }) {
  const { t } = useTranslation();
  const v = useRef(new Animated.Value(prefersReducedMotion() ? 1 : 0)).current;
  const [shown, setShown] = useState(prefersReducedMotion() ? delta : 0);
  useEffect(() => {
    const id = v.addListener(({ value }) => setShown(Math.round(value * delta)));
    Animated.timing(v, { toValue: 1, duration: 700, delay: 250, useNativeDriver: false }).start();
    return () => v.removeListener(id);
  }, [v, delta]);
  const color = delta > 0 ? colors.good : delta < 0 ? colors.bad : colors.soft;
  return (
    <Card style={styles.level} accessibilityLabel={t('duels.levelChangeA11y', { delta: signed(delta), rating })}>
      <Text style={[styles.delta, { color }]}>{signed(shown)}</Text>
      <Muted>{t('duels.newLevel', { rating })}</Muted>
    </Card>
  );
}

function Mark({ w, right }: { w?: EntryWord; right?: boolean }) {
  const content = !w ? <Text style={styles.time}> </Text>
    : w.outcome === 'solved' ? <><Check size={16} color={colors.good} strokeWidth={3} /><Text style={styles.time}>{secs(w.ms)} s</Text></>
      : <X size={16} color={colors.bad} strokeWidth={3} />;
  return <View style={[styles.mark, right && { justifyContent: 'flex-end' }]}>{content}</View>;
}

const styles = StyleSheet.create({
  headline: { color: colors.text, fontFamily: fonts.display, fontSize: 28, textAlign: 'center', marginTop: space.sm },
  scores: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.md },
  scoreBox: { flex: 1, alignItems: 'center', gap: 4 },
  scoreName: { fontFamily: fonts.displaySemi, fontSize: 16, maxWidth: 150 },
  big: { color: colors.text, fontFamily: fonts.displayHeavy, fontSize: 56, fontVariant: ['tabular-nums'] },
  level: { alignItems: 'center', gap: 2 },
  delta: { fontFamily: fonts.displayHeavy, fontSize: 32, fontVariant: ['tabular-nums'] },
  wordRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 32 },
  word: { flex: 1, color: colors.text, fontFamily: fonts.displaySemi, fontSize: 15, letterSpacing: 1, textAlign: 'center' },
  mark: { width: 72, flexDirection: 'row', alignItems: 'center', gap: 4 },
  time: { color: colors.soft, fontFamily: fonts.bodyMedium, fontSize: 13, fontVariant: ['tabular-nums'] },
});
