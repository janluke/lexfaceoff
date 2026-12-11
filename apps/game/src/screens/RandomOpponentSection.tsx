import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Clock3, Radio } from 'lucide-react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Card, Label, Monogram, Muted } from '../components/ui';
import { accentGradient, colors, fonts, radius, space } from '../theme';
import type { Level } from '../game/duels';

/**
 * Top of "Gioca online": your level and the two ways to play a random opponent.
 * "In differita" is the suggested one (it counts for the level), so it carries the accent.
 */
export function RandomOpponentSection({ name, level, onAsync, onLive, busy, seeking }: {
  name: string;
  /** null while loading or if the server can't be reached. */
  level: Level | null;
  onAsync: () => void;
  onLive: () => void;
  busy?: boolean;
  /** Already in the queue for an opponent in differita: the card says so and leads to Partite. */
  seeking?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <View style={{ gap: space.md }}>
      <LevelCard name={name} level={level} />
      <Label>{t('duels.random')}</Label>
      <View style={styles.pair}>
        <ModeCard primary icon={Clock3} title={t('duels.async')} subtitle={t(seeking ? 'duels.asyncSeeking' : 'duels.asyncSub')} onPress={onAsync} disabled={busy}
          accessibilityLabel={`${t('duels.random')}: ${t('duels.async')}. ${t(seeking ? 'duels.asyncSeeking' : 'duels.asyncSub')}`} />
        <ModeCard icon={Radio} title={t('duels.live')} subtitle={t('duels.liveSub')} onPress={onLive} disabled={busy}
          accessibilityLabel={`${t('duels.random')}: ${t('duels.live')}. ${t('duels.liveSub')}`} />
      </View>
    </View>
  );
}

/** "Il tuo livello 1240 · +18 questa settimana". */
export function LevelCard({ name, level }: { name: string; level: Level | null }) {
  const { t } = useTranslation();
  const week = level?.week ?? 0;
  return (
    <Card style={styles.level}>
      <Monogram name={name || '?'} size={48} />
      <View style={{ flex: 1, gap: 2 }}>
        <Muted style={styles.levelLabel}>{t('duels.level')}</Muted>
        <Text style={styles.levelValue} accessibilityLabel={level ? t('duels.levelA11y', { rating: level.rating }) : undefined}>
          {level ? level.rating : '—'}
        </Text>
      </View>
      {level && level.games > 0 ? (
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={[styles.delta, { color: week > 0 ? colors.good : week < 0 ? colors.bad : colors.soft }]}>{signed(week)}</Text>
          <Muted style={styles.small}>{t('duels.thisWeek')}</Muted>
        </View>
      ) : level ? (
        <Muted style={[styles.small, { maxWidth: 150, textAlign: 'right' }]}>{t('duels.levelNew')}</Muted>
      ) : null}
    </Card>
  );
}

function ModeCard({ icon: Icon, title, subtitle, onPress, primary, disabled, accessibilityLabel }: {
  icon: typeof Clock3; title: string; subtitle: string; onPress: () => void; primary?: boolean; disabled?: boolean;
  accessibilityLabel: string;
}) {
  return (
    <Card onPress={disabled ? undefined : onPress} accessibilityLabel={accessibilityLabel}
      style={[styles.mode, primary && styles.modePrimary, disabled && { opacity: 0.5 }]}>
      {primary && <LinearGradient colors={accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={[StyleSheet.absoluteFill, { borderRadius: radius.lg }]} />}
      <View style={styles.modeContent}>
        <Icon size={22} color={primary ? colors.white : colors.accentText} strokeWidth={2.2} />
        <Text style={styles.modeTitle}>{title}</Text>
        <Text style={[styles.modeSub, primary && { color: colors.white, opacity: 0.9 }]}>{subtitle}</Text>
      </View>
    </Card>
  );
}

export const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${Math.abs(n)}` : '±0');

const styles = StyleSheet.create({
  level: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  levelLabel: { fontSize: 13 },
  levelValue: { color: colors.text, fontFamily: fonts.displayHeavy, fontSize: 30, fontVariant: ['tabular-nums'] },
  delta: { fontFamily: fonts.display, fontSize: 18 },
  small: { fontSize: 12 },
  pair: { flexDirection: 'row', gap: space.md },
  modeContent: { gap: 6, zIndex: 1 },
  mode: { flex: 1, minHeight: 112, overflow: 'hidden', borderWidth: 1, borderColor: colors.line },
  modePrimary: { borderColor: 'transparent' },
  modeTitle: { color: colors.text, fontFamily: fonts.display, fontSize: 18 },
  modeSub: { color: colors.muted, fontFamily: fonts.bodyMedium, fontSize: 13 },
});
