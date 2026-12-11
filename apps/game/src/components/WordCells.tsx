import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { colors } from '../theme';

type Tone = 'normal' | 'good' | 'muted' | 'typed' | 'bad';

const toneStyle: Record<Tone, { bg: string; fg: string }> = {
  normal: { bg: colors.cellEmpty, fg: colors.text },
  good: { bg: '#24402f', fg: colors.good },
  muted: { bg: colors.cellEmpty, fg: colors.muted },
  typed: { bg: 'transparent', fg: colors.accent },
  bad: { bg: '#40242a', fg: colors.bad },
};

/** Una riga di caselle, una per lettera (null = casella vuota). */
export function WordCells({ letters, tone = 'normal' }: { letters: (string | null)[]; tone?: Tone }) {
  const { width } = useWindowDimensions();
  const avail = Math.min(width, 560) - 32;
  const gap = 6;
  const size = Math.max(22, Math.min(46, Math.floor((avail - gap * (letters.length - 1)) / letters.length)));
  const t = toneStyle[tone];
  return (
    <View style={[styles.row, { gap }]}>
      {letters.map((c, i) => (
        <View key={i} style={[styles.cell, { width: size, height: size * 1.25, backgroundColor: t.bg },
          tone === 'typed' && { borderBottomWidth: 2, borderColor: colors.line, borderRadius: 0 }]}>
          <Text style={[styles.text, { fontSize: size * 0.6, color: t.fg }]}>{(c ?? '').toUpperCase()}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'center' },
  cell: { borderRadius: 8, alignItems: 'center', justifyContent: 'center' },
  text: { fontWeight: '700' },
});
