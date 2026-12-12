import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Crown } from 'lucide-react-native';
import { colors, fonts } from '../../theme';
import { TimerRing } from './TimerRing';

/**
 * Name in the player's colour, big, next to their timer ring and solved-word count.
 * Duel: under it, a chip with a crown on the side of whoever is ahead.
 */
export function PlayerPill({ name, ms, running, total, color, solved, active, big, lastMs, leading, chipAlign = 'left' }: {
  name: string; ms: number; running?: boolean; total: number; color: string; solved: number; active: boolean; big?: boolean;
  /** Duel: time left at the last solved word (null = none yet). */
  lastMs?: number | null;
  /** Duel: would win if the match ended now. */
  leading?: boolean;
  /** Side the "In vantaggio" chip lines up with: left for the first player, right for the second. */
  chipAlign?: 'left' | 'right';
}) {
  const { t } = useTranslation();
  const ring = big ? 64 : 56;
  return (
    <View style={[styles.wrap, { alignItems: chipAlign === 'left' ? 'flex-start' : 'flex-end' }]}>
    <View style={[styles.pill, { height: ring + 12, borderRadius: (ring + 12) / 2 }]}
      accessible accessibilityLabel={`${name}: ${Math.ceil(ms / 1000)} s, ${t('game.score', { count: solved })}`}>
      <TimerRing ms={ms} running={running} total={total} color={color} size={ring} stroke={6} active={active} markMs={lastMs} />
      <View style={{ gap: 2, flexShrink: 1 }}>
        <Text style={[styles.name, { color, fontSize: big ? 30 : 24 }]} numberOfLines={1}>{name}</Text>
        <Text style={styles.words}>
          <Text style={styles.count}>{solved}</Text> {t('game.words', { count: solved })}
          {lastMs != null && <Text> · {t('game.lastAt')} <Text style={styles.count}>{(lastMs / 1000).toFixed(1)} s</Text></Text>}
        </Text>
      </View>
    </View>
    {leading && (
      <View style={[styles.lead, { backgroundColor: color }]} accessibilityLiveRegion="polite">
        <Crown size={14} color={colors.bg} fill={colors.bg} />
        <Text style={styles.leadText}>{t('game.leading')}</Text>
      </View>
    )}
    </View>
  );
}

const styles = StyleSheet.create({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: 6, paddingRight: 20, backgroundColor: colors.scrim, maxWidth: '100%' },
  name: { fontFamily: fonts.displayHeavy, lineHeight: undefined },
  words: { color: colors.soft, fontFamily: fonts.body, fontSize: 12 },
  wrap: { gap: 6, maxWidth: '100%' },
  lead: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 999 },
  leadText: { color: colors.bg, fontFamily: fonts.bodySemi, fontSize: 12, letterSpacing: 0.6, textTransform: 'uppercase' },
  count: { color: colors.text, fontFamily: fonts.displayHeavy, fontSize: 13 },
});
