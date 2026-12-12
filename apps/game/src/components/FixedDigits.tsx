import { StyleSheet, Text, View, type StyleProp, type TextStyle } from 'react-native';

/** Widest digit of Lexend (bold and extra bold: about 0.7 em). */
const DIGIT_EM = 0.7;

/**
 * A number whose digits each sit in a cell of the same width, so a changing value (a running
 * clock) doesn't make the whole number shift. Lexend has no tabular figures (no `tnum`), so
 * `fontVariant: ['tabular-nums']` does nothing with it. Other characters keep their own width.
 */
export function FixedDigits({ text, fontSize, style }: { text: string; fontSize: number; style?: StyleProp<TextStyle> }) {
  return (
    <View style={s.row} accessible={false}>
      {[...text].map((ch, i) => (
        /\d/.test(ch)
          ? <View key={i} style={{ width: fontSize * DIGIT_EM, alignItems: 'center' }}><Text style={[style, { fontSize }]}>{ch}</Text></View>
          : <Text key={i} style={[style, { fontSize }]}>{ch}</Text>
      ))}
    </View>
  );
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'baseline' },
});
