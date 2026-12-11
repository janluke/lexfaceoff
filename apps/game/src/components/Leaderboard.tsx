import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { ChallengeEntry } from '../game/api';
import { colors, fonts, radius } from '../theme';
import { Muted } from './ui';

const secs = (ms: number) => (ms / 1000).toFixed(1).replace('.', ',');

export function Leaderboard({ entries }: { entries: ChallengeEntry[] }) {
  const { t } = useTranslation();
  if (!entries.length) return <Muted>{t('challenges.nobody')}</Muted>;
  return (
    <View style={{ gap: 6 }}>
      {entries.map((e, i) => (
        <View key={i} style={[styles.row, e.me && styles.me]}>
          <Text style={styles.pos}>{i + 1}</Text>
          <Text style={styles.name} numberOfLines={1}>{e.name}{e.me ? ` (${t('players.you')})` : ''}</Text>
          <Text style={styles.score}>{t('game.score', { count: e.solved })}</Text>
          <Text style={styles.time}>{secs(e.tiebreakMs)} s</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.panel, borderRadius: radius.md, padding: 12, borderWidth: 1, borderColor: 'transparent' },
  me: { borderColor: colors.accentLine, backgroundColor: colors.accentTint },
  pos: { width: 24, color: colors.muted, fontFamily: fonts.display, fontSize: 15 },
  name: { flex: 1, color: colors.text, fontFamily: fonts.bodySemi, fontSize: 15 },
  score: { color: colors.text, fontFamily: fonts.display, fontSize: 14 },
  time: { width: 56, textAlign: 'right', color: colors.muted, fontFamily: fonts.body, fontSize: 13 },
});
