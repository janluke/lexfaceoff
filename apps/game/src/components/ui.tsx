import { useEffect, useRef, type ReactNode, type Ref } from 'react';
import {
  ActivityIndicator, Animated, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
  type StyleProp, type TextInputInstance, type TextInputProps, type TextStyle, type ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Check, ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { accentGradient, colors, CONTENT_MAX_WIDTH, fonts, radius, space } from '../theme';
import { playSound } from '../sound';

// ---------- Text ----------

type TextProps = { children: ReactNode; style?: StyleProp<TextStyle>; numberOfLines?: number };

export const Title = ({ children, style, numberOfLines }: TextProps) => (
  <Text accessibilityRole="header" numberOfLines={numberOfLines} style={[t.title, style]}>{children}</Text>
);
export const Heading = ({ children, style, numberOfLines }: TextProps) => (
  <Text accessibilityRole="header" numberOfLines={numberOfLines} style={[t.heading, style]}>{children}</Text>
);
export const Body = ({ children, style, numberOfLines }: TextProps) => (
  <Text numberOfLines={numberOfLines} style={[t.body, style]}>{children}</Text>
);
export const Muted = ({ children, style, numberOfLines }: TextProps) => (
  <Text numberOfLines={numberOfLines} style={[t.muted, style]}>{children}</Text>
);
/** Small uppercase section label ("DIFFICOLTÀ"). */
export const Label = ({ children, style }: TextProps) => <Text style={[t.label, style]}>{children}</Text>;

// ---------- Pressable with a light press-in scale and a light click ----------

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

function PressScale({ onPress, disabled, style, children, accessibilityLabel, accessibilityRole = 'button', accessibilityState }: {
  onPress?: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  accessibilityLabel?: string;
  accessibilityRole?: 'button' | 'switch' | 'radio' | 'tab' | 'link';
  accessibilityState?: { checked?: boolean; selected?: boolean; disabled?: boolean };
}) {
  const scale = useRef(new Animated.Value(1)).current;
  const to = (v: number) => Animated.spring(scale, { toValue: v, useNativeDriver: Platform.OS !== 'web', speed: 40, bounciness: 6 }).start();
  return (
    <AnimatedPressable onPress={onPress && (() => { playSound('click'); onPress(); })} disabled={disabled} onPressIn={() => to(0.97)} onPressOut={() => to(1)}
      accessibilityRole={accessibilityRole} accessibilityLabel={accessibilityLabel}
      accessibilityState={{ disabled, ...accessibilityState }}
      style={[style, { transform: [{ scale }] }, disabled && { opacity: 0.45 },
        Platform.OS === 'web' && ({ cursor: disabled ? 'auto' : 'pointer' } as ViewStyle)]}>
      {children}
    </AnimatedPressable>
  );
}

// ---------- Buttons ----------

export function Button({ label, sublabel, onPress, variant: v, primary: legacyPrimary, size = 'md', icon: Icon, disabled, loading, style, accessibilityLabel }: {
  label: string;
  /** @deprecated use variant="primary" */
  primary?: boolean;
  /** @deprecated ignored */
  active?: boolean;
  sublabel?: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'ghost';
  size?: 'lg' | 'md' | 'sm';
  icon?: LucideIcon;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const variant = v ?? (legacyPrimary ? 'primary' : 'secondary');
  const primary = variant === 'primary';
  const fg = primary ? colors.white : colors.text;
  const h = size === 'lg' ? 58 : size === 'md' ? 48 : 40;
  const content = (
    <View style={[b.inner, { minHeight: h, paddingHorizontal: size === 'sm' ? 16 : 20 }]}>
      {loading ? <ActivityIndicator color={fg} /> : (
        <>
          <View style={b.row}>
            {Icon && <Icon size={size === 'sm' ? 16 : 20} color={fg} strokeWidth={2.2} />}
            <Text style={[b.label, { color: fg, fontSize: size === 'lg' ? 18 : size === 'md' ? 16 : 14 }]}>{label}</Text>
          </View>
          {!!sublabel && <Text style={[b.sub, { color: fg }]}>{sublabel}</Text>}
        </>
      )}
    </View>
  );
  return (
    <PressScale onPress={onPress} disabled={disabled || loading} accessibilityLabel={accessibilityLabel ?? label}
      style={[b.base, { borderRadius: size === 'lg' ? radius.lg : size === 'md' ? radius.md : 20 },
        variant === 'secondary' && b.secondary, variant === 'ghost' && b.ghost, style]}>
      {primary ? (
        <LinearGradient colors={accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      ) : null}
      {content}
    </PressScale>
  );
}

/** Round 44 px icon button (exit, back, mic, camera). */
export function IconButton({ icon: Icon, label, onPress, active = true, size = 44, translucent, style }: {
  icon: LucideIcon; label: string; onPress: () => void; active?: boolean; size?: number; translucent?: boolean; style?: StyleProp<ViewStyle>;
}) {
  return (
    <PressScale onPress={onPress} accessibilityLabel={label}
      style={[{ width: size, height: size, borderRadius: size / 2, alignItems: 'center', justifyContent: 'center',
        backgroundColor: translucent ? colors.scrim : colors.panel, borderWidth: translucent ? 0 : 1, borderColor: colors.line }, style]}>
      <Icon size={size * 0.43} color={active ? colors.text : colors.bad} strokeWidth={2.2} />
    </PressScale>
  );
}

// ---------- Cards and rows ----------

export function Card({ children, style, onPress, selected, accessibilityLabel }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void; selected?: boolean; accessibilityLabel?: string;
}) {
  const s = [c.card, selected && c.selected, style];
  if (!onPress) return <View style={s}>{children}</View>;
  return <PressScale onPress={onPress} style={s} accessibilityLabel={accessibilityLabel}
    accessibilityState={selected === undefined ? undefined : { selected }}>{children}</PressScale>;
}

/** Square icon tile used on menu cards and list rows. */
export function IconTile({ icon: Icon, size = 44, color = colors.accentText }: { icon: LucideIcon; size?: number; color?: string }) {
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.32, backgroundColor: colors.accentTint, alignItems: 'center', justifyContent: 'center' }}>
      <Icon size={size * 0.5} color={color} strokeWidth={2} />
    </View>
  );
}

/** Tappable row: icon, title, subtitle, optional badge and chevron. */
export function ListRow({ icon, title, subtitle, onPress, badge, right, disabled }: {
  icon?: LucideIcon; title: string; subtitle?: string; onPress?: () => void; badge?: string | number; right?: ReactNode; disabled?: boolean;
}) {
  const inner = (
    <View style={c.row}>
      {icon && <IconTile icon={icon} size={42} />}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={c.rowTitle} numberOfLines={1}>{title}</Text>
        {!!subtitle && <Text style={t.small} numberOfLines={2}>{subtitle}</Text>}
      </View>
      {badge !== undefined && badge !== 0 && <Badge>{badge}</Badge>}
      {right}
      {onPress && !right && <ChevronRight size={20} color={colors.muted} />}
    </View>
  );
  if (!onPress) return <View style={c.card}>{inner}</View>;
  return <PressScale onPress={onPress} disabled={disabled} style={c.card} accessibilityLabel={subtitle ? `${title}. ${subtitle}` : title}>{inner}</PressScale>;
}

export function Badge({ children, tone = 'accent' }: { children: ReactNode; tone?: 'accent' | 'bad' }) {
  return (
    <View style={c.badge}>
      {tone === 'accent'
        ? <LinearGradient colors={accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
        : <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bad }]} />}
      <Text style={c.badgeText}>{children}</Text>
    </View>
  );
}

// ---------- Controls ----------

/** On/off switch with an animated knob. */
export function Toggle({ value, onChange, label, disabled }: { value: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  const x = useRef(new Animated.Value(value ? 1 : 0)).current;
  useEffect(() => {
    Animated.timing(x, { toValue: value ? 1 : 0, duration: 160, useNativeDriver: false }).start();
  }, [value, x]);
  return (
    <PressScale onPress={() => onChange(!value)} disabled={disabled} accessibilityRole="switch" accessibilityLabel={label}
      accessibilityState={{ checked: value }}>
      <Animated.View style={[c.track, { backgroundColor: x.interpolate({ inputRange: [0, 1], outputRange: [colors.line, colors.good] }) }]}>
        <Animated.View style={[c.knob, { transform: [{ translateX: x.interpolate({ inputRange: [0, 1], outputRange: [0, 20] }) }] }]} />
      </Animated.View>
    </PressScale>
  );
}

/** Checkbox with its label; the whole row is the target. */
export function Checkbox({ value, onChange, label }: { value: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <Pressable onPress={() => onChange(!value)} accessibilityRole="checkbox" accessibilityState={{ checked: value }} hitSlop={6}
      style={({ pressed }) => [c.checkRow, pressed && { opacity: 0.8 }]}>
      <View style={[c.checkBox, value && c.checkBoxOn]}>{value && <Check size={16} color={colors.white} strokeWidth={3} />}</View>
      <Text style={c.checkLabel}>{label}</Text>
    </Pressable>
  );
}

/** Two or three mutually exclusive options. */
export function Segmented<T extends string>({ options, value, onChange }: {
  options: { value: T; label: string }[]; value: T; onChange: (v: T) => void;
}) {
  return (
    <View style={c.seg} accessibilityRole="tablist">
      {options.map((o) => {
        const on = o.value === value;
        return (
          <Pressable key={o.value} onPress={() => { playSound('click'); onChange(o.value); }} accessibilityRole="tab" accessibilityState={{ selected: on }}
            style={[c.segItem, on && c.segOn]}>
            <Text style={[c.segText, on && { color: colors.text }]}>{o.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/** Radio-style choice card (difficulty, tournament format). */
export function ChoiceCard({ title, subtitle, selected, onPress, right }: {
  title: string; subtitle?: string; selected: boolean; onPress: () => void; right?: ReactNode;
}) {
  return (
    <PressScale onPress={onPress} accessibilityRole="radio" accessibilityState={{ checked: selected }} accessibilityLabel={title}
      style={[c.card, c.row, selected && c.selected]}>
      <View style={[c.radio, selected && { borderWidth: 0 }]}>
        {selected && <LinearGradient colors={accentGradient} style={[StyleSheet.absoluteFill, { borderRadius: 13 }]} />}
        {selected && <Text style={{ color: colors.white, fontFamily: fonts.displayHeavy, fontSize: 14 }}>✓</Text>}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={c.choiceTitle}>{title}</Text>
        {!!subtitle && <Text style={t.small}>{subtitle}</Text>}
      </View>
      {right}
    </PressScale>
  );
}

/** Round monogram (or player avatar) in a player's colour. */
export function Monogram({ name, color = colors.p1, size = 44 }: { name: string; color?: string; size?: number }) {
  return (
    <View accessibilityLabel={name} style={{ width: size, height: size, borderRadius: size / 2, borderWidth: Math.max(2, size / 30), borderColor: color,
      backgroundColor: `${color}26`, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color, fontFamily: fonts.display, fontSize: size * 0.42 }}>{(name.trim()[0] ?? '?').toUpperCase()}</Text>
    </View>
  );
}

export function TextField({ label, containerStyle, ref, ...props }: TextInputProps & {
  label?: string; containerStyle?: StyleProp<ViewStyle>; ref?: Ref<TextInputInstance>;
}) {
  return (
    <View style={[{ gap: 6 }, containerStyle]}>
      {!!label && <Text style={t.fieldLabel}>{label}</Text>}
      <TextInput ref={ref} placeholderTextColor={colors.muted} {...props} style={[c.input, props.style]} />
    </View>
  );
}

/** Inline message: errors in red, info in muted. */
export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'error' | 'good' }) {
  const color = tone === 'error' ? colors.bad : tone === 'good' ? colors.good : colors.soft;
  return (
    <View accessibilityLiveRegion="polite" style={[c.notice, { borderColor: tone === 'info' ? colors.line : color }]}>
      <Text style={[t.small, { color }]}>{children}</Text>
    </View>
  );
}

// ---------- Screen scaffolding ----------

/** Header with back button, title and optional right-hand content. */
export function ScreenHeader({ title, onBack, right }: { title: string; onBack?: () => void; right?: ReactNode }) {
  const { t: tr } = useTranslation();
  return (
    <View style={l.header}>
      {onBack && <IconButton icon={ChevronLeft} label={tr('common.back')} onPress={onBack} />}
      <Title style={{ flex: 1, fontSize: 22 }} numberOfLines={1}>{title}</Title>
      {right}
    </View>
  );
}

/** Scrollable page with the standard width, padding and an optional fixed footer (primary action). */
export function Screen({ children, footer, scroll = true, style }: {
  children: ReactNode; footer?: ReactNode; scroll?: boolean; style?: StyleProp<ViewStyle>;
}) {
  const body = scroll ? (
    <ScrollView contentContainerStyle={[l.content, style]} keyboardShouldPersistTaps="handled">{children}</ScrollView>
  ) : <View style={[l.content, { flex: 1 }, style]}>{children}</View>;
  return (
    <View style={l.root}>
      {body}
      {footer && <View style={l.footer}>{footer}</View>}
    </View>
  );
}

export const ui = StyleSheet.create({
  gap: { gap: space.md },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm, flexWrap: 'wrap' },
  // Legacy styles, kept until every screen uses the components above.
  screen: { flexGrow: 1, width: '100%', maxWidth: CONTENT_MAX_WIDTH, alignSelf: 'center', padding: 20, gap: 16 },
  title: { color: colors.text, fontSize: 30, fontFamily: fonts.display },
  h2: { color: colors.text, fontSize: 18, fontFamily: fonts.displaySemi, marginTop: 8 },
  text: { color: colors.text, fontSize: 16, lineHeight: 22, fontFamily: fonts.body },
  muted: { color: colors.muted, fontSize: 14, lineHeight: 20, fontFamily: fonts.body },
  input: { borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, padding: 12, color: colors.text, backgroundColor: colors.panel, fontSize: 16, fontFamily: fonts.body },
});

const t = StyleSheet.create({
  title: { color: colors.text, fontFamily: fonts.display, fontSize: 28, letterSpacing: -0.2 },
  heading: { color: colors.text, fontFamily: fonts.displaySemi, fontSize: 18 },
  body: { color: colors.text, fontFamily: fonts.body, fontSize: 16, lineHeight: 23 },
  muted: { color: colors.muted, fontFamily: fonts.body, fontSize: 15, lineHeight: 21 },
  small: { color: colors.muted, fontFamily: fonts.body, fontSize: 13, lineHeight: 18 },
  label: { color: colors.muted, fontFamily: fonts.bodySemi, fontSize: 12, letterSpacing: 1.2, textTransform: 'uppercase', marginTop: space.sm },
  fieldLabel: { color: colors.soft, fontFamily: fonts.bodyMedium, fontSize: 14 },
});

const b = StyleSheet.create({
  base: { overflow: 'hidden', justifyContent: 'center' },
  secondary: { backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.line },
  ghost: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.line },
  inner: { alignItems: 'center', justifyContent: 'center', paddingVertical: 8, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { fontFamily: fonts.display },
  sub: { fontFamily: fonts.bodyMedium, fontSize: 13, opacity: 0.85 },
});

const c = StyleSheet.create({
  card: { backgroundColor: colors.panel, borderRadius: radius.lg, padding: 14, borderWidth: 1, borderColor: 'transparent' },
  selected: { borderColor: colors.accentLine, borderWidth: 2, backgroundColor: colors.accentTint },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  rowTitle: { color: colors.text, fontFamily: fonts.bodySemi, fontSize: 16 },
  choiceTitle: { color: colors.text, fontFamily: fonts.display, fontSize: 17 },
  badge: { minWidth: 24, height: 24, paddingHorizontal: 8, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  badgeText: { color: colors.white, fontFamily: fonts.display, fontSize: 12 },
  track: { width: 52, height: 32, borderRadius: 16, padding: 3 },
  knob: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.bg },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'flex-start', paddingVertical: 4 },
  checkBox: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: colors.line, alignItems: 'center', justifyContent: 'center' },
  checkBoxOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  checkLabel: { color: colors.soft, fontFamily: fonts.body, fontSize: 14, flexShrink: 1 },
  seg: { flexDirection: 'row', backgroundColor: colors.panel, borderRadius: radius.md, padding: 4, gap: 4 },
  segItem: { flex: 1, minHeight: 40, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  segOn: { backgroundColor: colors.panelHigh, borderWidth: 1, borderColor: colors.accentLine },
  segText: { color: colors.muted, fontFamily: fonts.bodySemi, fontSize: 14 },
  radio: { width: 26, height: 26, borderRadius: 13, borderWidth: 2, borderColor: colors.line, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  input: { minHeight: 50, borderWidth: 1, borderColor: colors.line, borderRadius: radius.md, paddingHorizontal: 14, color: colors.text,
    backgroundColor: colors.panel, fontSize: 16, fontFamily: fonts.body },
  notice: { borderWidth: 1, borderRadius: radius.md, padding: 12, backgroundColor: colors.panel },
});

const l = StyleSheet.create({
  root: { flex: 1, width: '100%' },
  content: { flexGrow: 1, width: '100%', maxWidth: CONTENT_MAX_WIDTH, alignSelf: 'center', padding: space.lg, gap: space.md },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48 },
  footer: { width: '100%', maxWidth: CONTENT_MAX_WIDTH, alignSelf: 'center', paddingHorizontal: space.lg, paddingBottom: space.lg, paddingTop: space.sm, gap: space.sm },
});
