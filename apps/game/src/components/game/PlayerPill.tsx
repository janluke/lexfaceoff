import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { colors, fonts } from '../../theme';
import { TimerRing } from './TimerRing';

/** Name in the player's colour, big, next to their timer ring and solved-word count. */
export function PlayerPill({ name, ms, running, total, color, solved, active, big }: {
  name: string; ms: number; running?: boolean; total: number; color: string; solved: number; active: boolean; big?: boolean;
}) {
  const { t } = useTranslation();
  const ring = big ? 64 : 56;
  return (
    <View style={[styles.pill, { height: ring + 12, borderRadius: (ring + 12) / 2 }]}
      accessible accessibilityLabel={`${name}: ${Math.ceil(ms / 1000)} s, ${t('game.score', { count: solved })}`}>
      <TimerRing ms={ms} running={running} total={total} color={color} size={ring} stroke={6} active={active} />
      <View style={{ gap: 2, flexShrink: 1 }}>
        <Text style={[styles.name, { color, fontSize: big ? 30 : 24 }]} numberOfLines={1}>{name}</Text>
        <Text style={styles.words}><Text style={styles.count}>{solved}</Text> {t('game.words', { count: solved })}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 6, paddingRight: 20, backgroundColor: colors.scrim, maxWidth: '100%' },
  name: { fontFamily: fonts.displayHeavy, lineHeight: undefined },
  words: { color: colors.soft, fontFamily: fonts.body, fontSize: 12 },
  count: { color: colors.text, fontFamily: fonts.displayHeavy, fontSize: 13 },
});
