import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { fonts, radius } from '../theme';
import { playSound } from '../sound';

/** Google's "G" mark, in its official colours (the logo must not be recoloured). */
function GoogleMark({ size = 20 }: { size?: number }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 48 48" accessibilityElementsHidden importantForAccessibility="no">
      <Path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <Path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <Path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <Path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </Svg>
  );
}

/**
 * "Continua con Google", styled after Google's sign-in branding for dark themes
 * (near-black fill, grey outline, light text, the full-colour mark on the left).
 */
export function GoogleButton({ label, onPress, disabled, loading }: {
  label: string; onPress: () => void; disabled?: boolean; loading?: boolean;
}) {
  const off = disabled || loading;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !!off, busy: !!loading }}
      disabled={off} onPress={() => { playSound('click'); onPress(); }}
      style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => [
        s.button, (hovered || pressed) && !off && s.active, disabled && s.disabled,
      ]}>
      <View style={s.mark}>{loading ? <ActivityIndicator size="small" color="#E3E3E3" /> : <GoogleMark />}</View>
      <Text style={s.label} numberOfLines={1}>{label}</Text>
      <View style={s.mark} />
    </Pressable>
  );
}

const s = StyleSheet.create({
  button: {
    minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16,
    borderRadius: radius.md, borderWidth: 1, borderColor: '#8E918F', backgroundColor: '#131314',
  },
  active: { backgroundColor: '#1F1F21', borderColor: '#B4B7B5' },
  disabled: { opacity: 0.45 },
  mark: { width: 22, alignItems: 'center' },
  label: { flex: 1, textAlign: 'center', color: '#E3E3E3', fontFamily: fonts.bodySemi, fontSize: 16 },
});
