import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors } from '../theme';

const ROWS = ['qwertyuiop', 'asdfghjkl', '⌫zxcvbnm⏎'];

/** Tastiera a schermo: sempre presente, così si gioca anche senza voce e senza tastiera fisica. */
export function Keyboard({ onKey, disabled }: { onKey: (key: string) => void; disabled?: boolean }) {
  return (
    <View style={[styles.kb, disabled && { opacity: 0.5 }]}>
      {ROWS.map((row) => (
        <View key={row} style={styles.row}>
          {[...row].map((k) => {
            const wide = k === '⌫' || k === '⏎';
            return (
              <Pressable key={k} disabled={disabled} onPress={() => onKey(k === '⌫' ? 'Backspace' : k === '⏎' ? 'Enter' : k)}
                style={({ pressed }) => [styles.key, wide && styles.wide, k === '⏎' && styles.enter, pressed && styles.pressed]}>
                <Text style={[styles.label, k === '⏎' && { color: '#111' }]}>{k.toUpperCase()}</Text>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  kb: { gap: 6, width: '100%', maxWidth: 560, alignSelf: 'center' },
  row: { flexDirection: 'row', justifyContent: 'center', gap: 5 },
  key: { flex: 1, maxWidth: 46, height: 50, borderRadius: 7, backgroundColor: '#2a2e3a', alignItems: 'center', justifyContent: 'center' },
  wide: { flex: 1.5, maxWidth: 70 },
  enter: { backgroundColor: colors.accent },
  pressed: { backgroundColor: '#3a3f4d' },
  label: { color: colors.text, fontSize: 18, fontWeight: '600' },
});
