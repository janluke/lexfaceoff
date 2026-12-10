import { Pressable, StyleSheet, Text, type ViewStyle } from 'react-native';
import { colors } from '../theme';

export function Button({ label, onPress, primary, active, disabled, style }: {
  label: string; onPress: () => void; primary?: boolean; active?: boolean; disabled?: boolean; style?: ViewStyle;
}) {
  return (
    <Pressable onPress={onPress} disabled={disabled}
      style={({ pressed }) => [styles.btn, primary && styles.primary, active && styles.active, pressed && { opacity: 0.8 }, disabled && { opacity: 0.4 }, style]}>
      <Text style={[styles.label, primary && { color: '#111', fontWeight: '700' }]}>{label}</Text>
    </Pressable>
  );
}

export const ui = StyleSheet.create({
  screen: { flexGrow: 1, width: '100%', maxWidth: 560, alignSelf: 'center', padding: 20, gap: 16 },
  title: { color: colors.text, fontSize: 34, fontWeight: '800' },
  h2: { color: colors.text, fontSize: 18, fontWeight: '700', marginTop: 8 },
  text: { color: colors.text, fontSize: 16, lineHeight: 22 },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' },
  input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 12, color: colors.text, backgroundColor: colors.panel, fontSize: 16 },
});

const styles = StyleSheet.create({
  btn: { borderWidth: 1, borderColor: colors.border, borderRadius: 12, paddingVertical: 14, paddingHorizontal: 16, backgroundColor: colors.panel, alignItems: 'center' },
  primary: { backgroundColor: colors.accent, borderColor: colors.accent },
  active: { borderColor: colors.accent },
  label: { color: colors.text, fontSize: 16 },
});
