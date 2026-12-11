import { StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

/** Orologio di un giocatore: nome, secondi rimasti e barra. */
export function Clock({ name, ms, total, active, color, score }: {
  name: string; ms: number; total: number; active: boolean; color: string; score: number;
}) {
  const secs = Math.ceil(ms / 1000);
  const low = active && ms < 10_000;
  return (
    <View style={[styles.box, active && { borderColor: color }]}>
      <View style={styles.top}>
        <Text style={[styles.name, { color: active ? color : colors.muted }]} numberOfLines={1}>{name}</Text>
        <Text style={styles.score}>{score}</Text>
      </View>
      <Text style={[styles.secs, low && { color: colors.bad }]}>{secs}</Text>
      <View style={styles.track}>
        <View style={[styles.bar, { width: `${(100 * ms) / total}%`, backgroundColor: low ? colors.bad : color }]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { flex: 1, borderWidth: 2, borderColor: 'transparent', borderRadius: 12, padding: 10, backgroundColor: colors.panel, gap: 4 },
  top: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
  name: { fontSize: 14, fontWeight: '600', flexShrink: 1 },
  score: { color: colors.text, fontSize: 14, fontWeight: '700' },
  secs: { color: colors.text, fontSize: 32, fontWeight: '700', fontVariant: ['tabular-nums'] },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.cellEmpty, overflow: 'hidden' },
  bar: { height: 6 },
});
