import { Animated, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { LinearGradient } from 'expo-linear-gradient';
import { compareScores, playerScore, type MatchState, type RedactedMatch, type Score } from '@lexfaceoff/game-core';
import { Button, Card, Label, Monogram, Notice, Screen } from '../components/ui';
import { useEntrance } from '../components/motion';
import { accentGradient, colors, fonts, PLAYER_COLORS, space } from '../theme';
import { Leaderboard } from '../components/Leaderboard';
import { ShareButtons } from '../components/ShareButtons';
import type { ChallengeEntry } from '../game/api';

const secs = (ms: number) => (ms / 1000).toFixed(1);

/** End of a match: score (or winner), record, ranking of a challenge, actions, words played. */
export function ResultsScreen({ state, newBest, opponent, onAgain, onHome, shareUrl, againLabel, footer, leaderboard }: {
  state: MatchState | RedactedMatch;
  newBest?: boolean;
  /** Asynchronous challenge: score of whoever sent it. */
  opponent?: { name: string; score: Score };
  onAgain?: () => void;
  onHome: () => void;
  shareUrl?: string;
  againLabel?: string;
  footer?: React.ReactNode;
  /** Challenge saved on the server: ranking (null = saving, string = error). */
  leaderboard?: ChallengeEntry[] | null | string;
}) {
  const { t } = useTranslation();
  const duel = state.players.length === 2;
  const me = playerScore(state.players[0]!);
  const hero = useEntrance(0);
  const rest = useEntrance(150);

  let headline = t('results.title');
  // Duel decided on equal words by the time left at the last solved word: say why, and show the times.
  const byTime = duel && state.end === 'tiebreak';
  let why: string | null = null;
  if (duel && state.winner !== null) {
    headline = t('results.winner', { name: state.players[state.winner]!.name });
    if (byTime) why = t('results.tiebreakWhy');
  } else if (duel && state.end === 'draw') {
    headline = t('results.draw');
    why = t(playerScore(state.players[0]!).solved === 0 ? 'results.drawWhy' : 'results.drawTieWhy');
  }
  else if (opponent) {
    const c = compareScores(me, opponent.score);
    headline = t(c > 0 ? 'results.challengeWin' : c < 0 ? 'results.challengeLose' : 'results.challengeTie', { name: opponent.name });
  }
  const sides = duel
    ? state.players.map((p, i) => ({ name: p.name, score: playerScore(p), color: PLAYER_COLORS[i]!, winner: state.winner === i }))
    : opponent ? [
      { name: state.players[0]!.name, score: me, color: PLAYER_COLORS[0], winner: compareScores(me, opponent.score) > 0 },
      { name: opponent.name, score: opponent.score, color: PLAYER_COLORS[1], winner: compareScores(me, opponent.score) < 0 },
    ] : null;

  return (
    <Screen footer={
      <View style={{ gap: space.sm }}>
        {onAgain && <Button variant="primary" size="lg" label={againLabel ?? t('results.again')} onPress={onAgain} />}
        <Button label={t('results.home')} onPress={onHome} />
      </View>
    }>
      <Animated.View style={[styles.hero, hero]}>
        <Text style={styles.kicker}>{t('results.title')}</Text>
        {sides ? (
          <>
            <Text style={styles.headline} accessibilityRole="header">{headline}</Text>
            {why && <Text style={styles.why}>{why}</Text>}
            <View style={styles.versus}>
              {sides.map((x) => (
                <View key={x.name} style={[styles.side, x.winner && { borderColor: x.color }]}>
                  <Monogram name={x.name} color={x.color} size={48} />
                  <Text style={[styles.sideName, { color: x.color }]} numberOfLines={1}>{x.name}</Text>
                  <Text style={styles.sideScore}>{x.score.solved}</Text>
                  <Text style={styles.small}>{t('results.solved')}</Text>
                  {byTime && x.score.solved > 0 && (
                    <Text style={styles.small} accessibilityLabel={`${t('results.tiebreak')}: ${secs(x.score.tiebreakMs)} s`}>{secs(x.score.tiebreakMs)} s</Text>
                  )}
                </View>
              ))}
            </View>
          </>
        ) : (
          <>
            <Text style={styles.big} accessibilityLabel={`${me.solved} ${t('results.solved')}`}>{me.solved}</Text>
            <Text style={styles.sub}>{t('results.solved')}</Text>
            {newBest && (
              <View style={styles.record}>
                <LinearGradient colors={accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
                <Text style={styles.recordText}>{t('results.newBest')}</Text>
              </View>
            )}
          </>
        )}
      </Animated.View>

      <Animated.View style={[{ gap: space.md }, rest]}>
        {!sides && me.solved > 0 && (
          <Card style={styles.stat}>
            <Text style={styles.statNum}>{secs(me.tiebreakMs)} s</Text>
            <Text style={styles.small}>{t('results.tiebreak')}</Text>
          </Card>
        )}
        {leaderboard !== undefined && (
          <View style={{ gap: space.sm }}>
            <Label>{t('challenges.ranking')}</Label>
            {leaderboard === null ? <Notice>{t('challenges.saving')}</Notice>
              : typeof leaderboard === 'string' ? <Notice tone="error">{t('online.error', { error: leaderboard })}</Notice>
                : <Leaderboard entries={leaderboard} />}
          </View>
        )}
        {footer}
        {shareUrl && (
          <ShareButtons url={shareUrl} title={t('results.share')}
            message={(() => {
              const name = state.players[0]!.name === t('players.you') ? t('share.someone') : state.players[0]!.name;
              return me.solved ? t('share.challengeMsg', { name, count: me.solved }) : t('share.challengeOpenMsg', { name });
            })()} />
        )}
        <Label>{t('results.words')}</Label>
        {state.players.map((p, i) => (
          <View key={p.id} style={{ gap: 6 }}>
            {duel && <Text style={[styles.small, { color: PLAYER_COLORS[i], fontFamily: fonts.bodySemi }]}>{p.name}</Text>}
            {p.results.map((r, j) => (
              <View key={j} style={styles.wordRow}>
                <View style={[styles.dot, { backgroundColor: r.outcome === 'solved' ? colors.good : colors.bad }]} />
                <Text style={styles.word}>{r.word.toUpperCase()}</Text>
                <Text style={styles.small}>{r.outcome === 'solved' ? `${secs(r.ms)} s` : t('game.timeout')}</Text>
              </View>
            ))}
          </View>
        ))}
      </Animated.View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  hero: { alignItems: 'center', paddingTop: space.lg, paddingBottom: space.sm, gap: 4 },
  kicker: { color: colors.muted, fontFamily: fonts.bodySemi, fontSize: 13, letterSpacing: 1.4, textTransform: 'uppercase' },
  headline: { color: colors.text, fontFamily: fonts.display, fontSize: 28, textAlign: 'center', marginVertical: space.sm },
  why: { color: colors.soft, fontFamily: fonts.body, fontSize: 15, textAlign: 'center', marginTop: -space.xs, marginBottom: space.sm },
  big: { color: colors.text, fontFamily: fonts.displayHeavy, fontSize: 96, lineHeight: 104 },
  sub: { color: colors.soft, fontFamily: fonts.body, fontSize: 16 },
  record: { marginTop: space.sm, height: 34, paddingHorizontal: 16, borderRadius: 17, overflow: 'hidden', justifyContent: 'center' },
  recordText: { color: colors.white, fontFamily: fonts.display, fontSize: 14 },
  versus: { flexDirection: 'row', gap: space.md, alignSelf: 'stretch' },
  side: { flex: 1, alignItems: 'center', gap: 4, padding: 14, borderRadius: 18, backgroundColor: colors.panel, borderWidth: 2, borderColor: 'transparent' },
  sideName: { fontFamily: fonts.display, fontSize: 18 },
  sideScore: { color: colors.text, fontFamily: fonts.displayHeavy, fontSize: 44 },
  stat: { alignItems: 'center', gap: 2 },
  statNum: { color: colors.text, fontFamily: fonts.displayHeavy, fontSize: 22 },
  small: { color: colors.muted, fontFamily: fonts.body, fontSize: 13 },
  wordRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.panel, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  word: { flex: 1, color: colors.text, fontFamily: fonts.display, fontSize: 16, letterSpacing: 1 },
});
