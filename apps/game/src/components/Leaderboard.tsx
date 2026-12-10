import { Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { ChallengeEntry } from '../game/api';
import { colors } from '../theme';
import { ui } from './ui';

const secs = (ms: number) => (ms / 1000).toFixed(1).replace('.', ',');

export function Leaderboard({ entries }: { entries: ChallengeEntry[] }) {
  const { t } = useTranslation();
  if (!entries.length) return <Text style={ui.muted}>{t('challenges.nobody')}</Text>;
  return (
    <View style={{ gap: 6 }}>
      {entries.map((e, i) => (
        <View key={i} style={[ui.row, { backgroundColor: colors.panel, borderRadius: 10, padding: 12, flexWrap: 'nowrap' },
          e.me && { borderWidth: 1, borderColor: colors.accent }]}>
          <Text style={[ui.text, { width: 28, color: colors.muted }]}>{i + 1}</Text>
          <Text style={[ui.text, { flex: 1 }]} numberOfLines={1}>{e.name}{e.me ? ` (${t('players.you')})` : ''}</Text>
          <Text style={[ui.text, { fontWeight: '700' }]}>{t('game.score', { count: e.solved })}</Text>
          <Text style={[ui.muted, { width: 60, textAlign: 'right' }]}>{secs(e.tiebreakMs)} s</Text>
        </View>
      ))}
    </View>
  );
}
