import { useState } from 'react';
import { Platform, ScrollView, Share, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { compareScores, playerScore, type MatchState, type Score } from '@lexfaceoff/game-core';
import { Button, ui } from '../components/ui';
import { colors } from '../theme';
import { PLAYER_COLORS } from './GameScreen';
import { Leaderboard } from '../components/Leaderboard';
import type { ChallengeEntry } from '../game/api';

const secs = (ms: number) => (ms / 1000).toFixed(1).replace('.', ',');

export function ResultsScreen({ state, newBest, opponent, onAgain, onHome, shareUrl, againLabel, footer, leaderboard }: {
  state: MatchState;
  newBest?: boolean;
  /** Sfida asincrona: punteggio di chi ha sfidato. */
  opponent?: { name: string; score: Score };
  onAgain?: () => void;
  onHome: () => void;
  shareUrl?: string;
  againLabel?: string;
  footer?: React.ReactNode;
  /** Sfida sul server: classifica (null = salvataggio in corso, string = errore). */
  leaderboard?: ChallengeEntry[] | null | string;
}) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  const duel = state.players.length === 2;
  const me = playerScore(state.players[0]!);

  const share = async () => {
    if (!shareUrl) return;
    if (Platform.OS === 'web') {
      const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void> };
      if (nav.share && /Android|iPhone|iPad/.test(navigator.userAgent)) await nav.share({ url: shareUrl }).catch(() => {});
      else { await navigator.clipboard.writeText(shareUrl); setCopied(true); }
    } else await Share.share({ message: shareUrl });
  };

  let headline = t('results.title');
  if (duel && state.winner !== null) headline = t('results.winner', { name: state.players[state.winner]!.name });
  else if (opponent) {
    const c = compareScores(me, opponent.score);
    headline = t(c > 0 ? 'results.challengeWin' : c < 0 ? 'results.challengeLose' : 'results.challengeTie', { name: opponent.name });
  }

  return (
    <ScrollView contentContainerStyle={ui.screen}>
      <Text style={[ui.title, { fontSize: 28, marginTop: 24 }]}>{headline}</Text>
      {newBest && <Text style={[ui.text, { color: colors.accent, fontWeight: '700' }]}>{t('results.newBest')}</Text>}

      <View style={styles.scores}>
        {state.players.map((p, i) => {
          const sc = playerScore(p);
          return (
            <View key={p.id} style={styles.scoreBox}>
              {(duel || opponent) && <Text style={[ui.muted, { color: PLAYER_COLORS[i] }]}>{p.name}</Text>}
              <Text style={styles.big}>{sc.solved}</Text>
              <Text style={ui.muted}>{t('results.solved')}</Text>
              <Text style={ui.muted}>{t('results.tiebreak')}: {secs(sc.tiebreakMs)} s</Text>
            </View>
          );
        })}
        {opponent && (
          <View style={styles.scoreBox}>
            <Text style={[ui.muted, { color: colors.p2 }]}>{opponent.name}</Text>
            <Text style={styles.big}>{opponent.score.solved}</Text>
            <Text style={ui.muted}>{t('results.solved')}</Text>
            <Text style={ui.muted}>{t('results.tiebreak')}: {secs(opponent.score.tiebreakMs)} s</Text>
          </View>
        )}
      </View>

      {leaderboard !== undefined && (
        <View style={{ gap: 8 }}>
          <Text style={ui.h2}>{t('challenges.ranking')}</Text>
          {leaderboard === null ? <Text style={ui.muted}>{t('challenges.saving')}</Text>
            : typeof leaderboard === 'string' ? <Text style={[ui.muted, { color: colors.bad }]}>{t('online.error', { error: leaderboard })}</Text>
            : <Leaderboard entries={leaderboard} />}
        </View>
      )}
      {footer}
      {onAgain && <Button label={againLabel ?? t('results.again')} primary onPress={onAgain} />}
      {shareUrl && <Button label={copied ? t('results.copied') : t('results.share')} onPress={share} />}
      <Button label={t('results.home')} onPress={onHome} />

      <Text style={ui.h2}>{t('results.words')}</Text>
      {state.players.map((p, i) => (
        <View key={p.id} style={{ gap: 6 }}>
          {duel && <Text style={[ui.muted, { color: PLAYER_COLORS[i] }]}>{p.name}</Text>}
          {p.results.map((r, j) => (
            <View key={j} style={styles.wordRow}>
              <Text style={[ui.text, { color: r.outcome === 'solved' ? colors.good : r.outcome === 'passed' ? colors.muted : colors.bad }]}>
                {r.word.toUpperCase()}
              </Text>
              <Text style={ui.muted}>{t(`game.${r.outcome}`)} · {secs(r.ms)} s</Text>
            </View>
          ))}
        </View>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scores: { flexDirection: 'row', gap: 12 },
  scoreBox: { flex: 1, backgroundColor: colors.panel, borderRadius: 12, padding: 14, alignItems: 'center', gap: 2 },
  big: { color: colors.text, fontSize: 48, fontWeight: '800' },
  wordRow: { flexDirection: 'row', justifyContent: 'space-between', borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.border, paddingVertical: 6 },
});
