import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useTranslation } from 'react-i18next';
import { Check, ChevronDown, Delete, Keyboard as KeyboardIcon } from 'lucide-react-native';
import { accentGradient, colors, fonts } from '../../theme';

/**
 * Whether the on-screen keyboard is needed: always on phones and tablets (native apps), and on
 * the web only for touch-first devices. A desktop browser (fine pointer that can hover) already
 * has a physical keyboard, whatever the window width.
 */
export function needsOnScreenKeyboard(): boolean {
  if (Platform.OS !== 'web') return true;
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(pointer: coarse), (hover: none)').matches;
}

const ROWS = ['qwertyuiop', 'asdfghjkl', '⌫zxcvbnm⏎'];

/**
 * On-screen keyboard. With `onCollapse` it shows a small handle to fold it away; folded,
 * only a "Tastiera" button remains (split-screen duels on phones).
 */
export function Keyboard({ onKey, disabled, collapsed, onCollapse, onExpand }: {
  onKey: (key: string) => void;
  disabled?: boolean;
  collapsed?: boolean;
  onCollapse?: () => void;
  onExpand?: () => void;
}) {
  const { t } = useTranslation();
  if (collapsed) {
    return (
      <View style={styles.collapsedBar}>
        <Pressable onPress={onExpand} accessibilityRole="button" accessibilityLabel={t('game.showKeyboard')} style={styles.expandBtn}>
          <KeyboardIcon size={20} color={colors.text} />
          <Text style={styles.expandLabel}>{t('game.keyboard')}</Text>
        </Pressable>
      </View>
    );
  }
  return (
    <View style={[styles.kb, disabled && { opacity: 0.5 }]}>
      {onCollapse && (
        <Pressable onPress={onCollapse} accessibilityRole="button" accessibilityLabel={t('game.hideKeyboard')} style={styles.handle} hitSlop={8}>
          <ChevronDown size={16} color={colors.soft} strokeWidth={2.4} />
        </Pressable>
      )}
      {ROWS.map((row) => (
        <View key={row} style={styles.row}>
          {[...row].map((k) => {
            const back = k === '⌫';
            const enter = k === '⏎';
            return (
              <Pressable key={k} disabled={disabled} onPress={() => onKey(back ? 'Backspace' : enter ? 'Enter' : k)}
                accessibilityRole="button" accessibilityLabel={back ? t('game.delete') : enter ? t('game.confirm') : k.toUpperCase()}
                style={({ pressed }) => [styles.key, (back || enter) && styles.wide, back && styles.back, pressed && styles.pressed]}>
                {enter && <LinearGradient colors={accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />}
                <View style={styles.keyContent}>
                  {back ? <Delete size={20} color={colors.text} /> : enter ? <Check size={20} color={colors.white} strokeWidth={2.6} />
                    : <Text style={styles.label}>{k.toUpperCase()}</Text>}
                </View>
              </Pressable>
            );
          })}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  kb: { gap: 7, width: '100%', maxWidth: 560, alignSelf: 'center', paddingHorizontal: 6, paddingTop: 4 },
  handle: { position: 'absolute', top: -14, alignSelf: 'center', width: 56, height: 22, borderRadius: 11, borderWidth: 1, borderColor: colors.line,
    backgroundColor: colors.panel, alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  row: { flexDirection: 'row', justifyContent: 'center', gap: 5 },
  key: { flex: 1, maxWidth: 46, height: 48, borderRadius: 9, backgroundColor: colors.panelHigh, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  wide: { flex: 1.5, maxWidth: 66 },
  back: { backgroundColor: colors.line },
  pressed: { backgroundColor: colors.line, transform: [{ scale: 0.94 }] },
  keyContent: { position: 'relative', zIndex: 1 },
  label: { color: colors.text, fontSize: 18, fontFamily: fonts.displaySemi },
  collapsedBar: { alignItems: 'center', justifyContent: 'center', paddingVertical: 10 },
  expandBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 44, paddingHorizontal: 20, borderRadius: 22, borderWidth: 1,
    borderColor: colors.line, backgroundColor: colors.panel },
  expandLabel: { color: colors.text, fontFamily: fonts.bodySemi, fontSize: 15 },
});
