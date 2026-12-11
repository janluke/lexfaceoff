import { useRef, type ComponentRef, type RefObject } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { colors, fonts, radius } from '../theme';
import type { BirthParts } from './birthdate';

type Input = ComponentRef<typeof TextInput>;

/**
 * Birth date as three numeric boxes (day, month, year): faster than a calendar picker for
 * a date decades ago, and the same on web, Android and TV. Focus moves on when a box is full.
 */
export function BirthDateField({ value, onChange, error }: { value: BirthParts; onChange: (v: BirthParts) => void; error?: boolean }) {
  const { t } = useTranslation();
  const month = useRef<Input>(null);
  const year = useRef<Input>(null);
  const digits = (s: string) => s.replace(/\D/g, '');
  const box = (key: keyof BirthParts, max: number, next?: RefObject<Input | null>, ref?: RefObject<Input | null>) => (
    <View style={{ flex: max === 4 ? 1.6 : 1, gap: 4 }}>
      <Text style={s.small}>{t(`account.birth.${key}`)}</Text>
      <TextInput ref={ref} value={value[key]} maxLength={max} keyboardType="number-pad" inputMode="numeric"
        accessibilityLabel={`${t('account.birth.label')}: ${t(`account.birth.${key}`)}`}
        placeholder={t(`account.birth.${key}Placeholder`)} placeholderTextColor={colors.muted}
        autoComplete={key === 'day' ? 'birthdate-day' : key === 'month' ? 'birthdate-month' : 'birthdate-year'}
        onChangeText={(text) => {
          const v = digits(text);
          onChange({ ...value, [key]: v });
          if (v.length === max) next?.current?.focus();
        }}
        style={[s.input, error && { borderColor: colors.bad }]} />
    </View>
  );
  return (
    <View style={{ gap: 6 }}>
      <Text style={s.label}>{t('account.birth.label')}</Text>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        {box('day', 2, month)}
        {box('month', 2, year, month)}
        {box('year', 4, undefined, year)}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  label: { color: colors.soft, fontFamily: fonts.bodyMedium, fontSize: 14 },
  small: { color: colors.muted, fontFamily: fonts.body, fontSize: 12 },
  input: { minHeight: 50, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: 14, color: colors.text,
    backgroundColor: colors.panel, fontSize: 18, fontFamily: fonts.displaySemi, textAlign: 'center' },
});
