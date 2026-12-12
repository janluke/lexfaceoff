import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Crown } from 'lucide-react-native';
import { colors, fonts } from '../../theme';

/**
 * Duel: the player's name in their colour and, under it, how many answers they gave and the time
 * left at the last one. A crown in front of that line marks who would win if the match ended now.
 * The timer is a separate element (TimerRing) on the other side of the half.
 */
export function PlayerCard({ name, color, solved, lastMs, leading, big }: {
  name: string; color: string; solved: number;
  /** Time left at the last solved word (null = none yet). */
  lastMs: number | null;
  /** Would win if the match ended now. */
  leading: boolean;
  big?: boolean;
}) {
  const { t } = useTranslation();
  const last = lastMs == null ? null : `${(lastMs / 1000).toFixed(1)} s`;
  const label = [name, last && t('game.answersAtA11y', { count: solved, time: last }), leading && t('game.leading')]
    .filter(Boolean).join(', ');
  return (
    <View style={[styles.card, big && styles.cardBig]} accessible accessibilityLabel={label}>
      <Text style={[styles.name, { color, fontSize: big ? 30 : 22 }]} numberOfLines={1}>{name}</Text>
      <View style={styles.stats}>
        {last != null ? (
          <>
            {leading && <Crown size={big ? 17 : 15} color={color} fill={color} />}
            <Text style={styles.text} numberOfLines={1}>
              <Text style={styles.strong}>{solved}</Text> {t('game.answersAt', { count: solved })} <Text style={styles.strong}>{last}</Text>
            </Text>
          </>
        ) : <Text style={styles.text}>{' '}</Text>}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.scrim, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 8, gap: 2, alignItems: 'flex-start', flexShrink: 1 },
  cardBig: { borderRadius: 18, paddingHorizontal: 18, paddingVertical: 10, gap: 3 },
  name: { fontFamily: fonts.displayHeavy, lineHeight: undefined },
  stats: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  text: { color: colors.soft, fontFamily: fonts.body, fontSize: 13 },
  strong: { color: colors.text, fontFamily: fonts.displayHeavy, fontSize: 14 },
});
