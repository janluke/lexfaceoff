import type { ReactNode } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Settings, Smartphone, Trophy, Users, Zap, type LucideIcon } from 'lucide-react-native';
import { Badge, Card, IconTile, Monogram, Screen } from '../components/ui';
import { colors, fonts, space } from '../theme';
import { useEntrance } from '../components/motion';
import { Avatar } from '../account/Avatar';
import type { Me } from '../game/api';

/**
 * Main menu: three sections with the same weight (offline, online, tournaments), the bell for
 * notifications and the avatar in the header, friends and settings at the bottom.
 */
export function HomeScreen({ me, onlineAvailable, bell, badges, friendsBadge, onOffline, onOnline, onTournaments, onProfile, onFriends, onSettings }: {
  /** Signed-in player (their avatar in the header), or null. */
  me: Me | null;
  onlineAvailable: boolean;
  /** Notification bell with its panel (only with an account). */
  bell?: ReactNode;
  /** Things waiting in each section, shown as a small badge on its card ("2 da giocare"). */
  badges?: { online?: number; tournaments?: number };
  /** Pending friend requests. */
  friendsBadge: number;
  onOffline: () => void;
  onOnline: () => void;
  /** Online tournaments among friends: the card is shown once the section exists. */
  onTournaments?: () => void;
  onProfile: () => void;
  onFriends: () => void;
  onSettings: () => void;
}) {
  const { t } = useTranslation();
  const badge = (area: 'online' | 'tournaments') => {
    const count = onlineAvailable ? badges?.[area] ?? 0 : 0;
    return count ? t(`notifications.area.${area}`, { count }) : undefined;
  };
  const cards: { key: string; icon: LucideIcon; title: string; subtitle: string; onPress: () => void; disabled?: boolean; badge?: string }[] = [
    { key: 'offline', icon: Smartphone, title: t('menu.offline'), subtitle: t('menu.offlineSub'), onPress: onOffline },
    { key: 'online', icon: Zap, title: t('menu.online'), subtitle: onlineAvailable ? t('menu.onlineSub') : t('online.unavailable'), onPress: onOnline, disabled: !onlineAvailable, badge: badge('online') },
  ];
  if (onTournaments) cards.push({ key: 'tournaments', icon: Trophy, title: t('menu.tournaments'), subtitle: t('menu.tournamentsSub'), onPress: onTournaments, disabled: !onlineAvailable, badge: badge('tournaments') });

  return (
    <Screen footer={
      <View style={styles.bottom}>
        <BottomButton icon={Users} label={t('menu.friends')} badge={friendsBadge} onPress={onFriends} disabled={!onlineAvailable} />
        <BottomButton icon={Settings} label={t('menu.settings')} onPress={onSettings} />
      </View>
    }>
      <View style={styles.header}>
        <Text style={styles.logo} accessibilityRole="header">LEX<Text style={{ color: colors.accentText }}>FACE</Text>OFF</Text>
        <View style={styles.headerRight}>
          {onlineAvailable && bell}
          <Card onPress={onProfile} accessibilityLabel={t('menu.profile')} style={styles.avatarBtn}>
            {me ? <Avatar me={me} size={44} /> : <Monogram name="?" color={colors.accentText} size={44} />}
          </Card>
        </View>
      </View>
      <View style={styles.cards}>
        {cards.map(({ key, ...c }, i) => <MenuCard key={key} index={i} {...c} />)}
      </View>
    </Screen>
  );
}

function MenuCard({ icon: Icon, title, subtitle, onPress, disabled, index, badge }: {
  icon: LucideIcon; title: string; subtitle: string; onPress: () => void; disabled?: boolean; index: number; badge?: string;
}) {
  const anim = useEntrance(index * 70);
  return (
    <Animated.View style={anim}>
      <Card onPress={disabled ? undefined : onPress} accessibilityLabel={badge ? `${title}. ${badge}. ${subtitle}` : `${title}. ${subtitle}`}
        style={[styles.card, disabled && { opacity: 0.5 }]}>
        {/* Large faint copy of the icon bleeding off the top-right corner. */}
        <View style={styles.watermark} pointerEvents="none">
          <Icon size={150} color={colors.accentLine} strokeWidth={1.5} />
        </View>
        <View style={styles.cardBody}>
          <IconTile icon={Icon} size={44} />
          <Text style={styles.cardTitle}>{title}</Text>
          <Text style={styles.cardSub}>{subtitle}</Text>
        </View>
        {badge && <View style={styles.cardBadge}><Badge>{badge}</Badge></View>}
      </Card>
    </Animated.View>
  );
}

function BottomButton({ icon: Icon, label, badge, onPress, disabled }: { icon: LucideIcon; label: string; badge?: number; onPress: () => void; disabled?: boolean }) {
  return (
    <Card onPress={disabled ? undefined : onPress} accessibilityLabel={label} style={[styles.bottomBtn, { flex: 1 }, disabled && { opacity: 0.5 }]}>
      <Icon size={20} color={colors.soft} />
      <Text style={styles.bottomLabel}>{label}</Text>
      {!!badge && <Badge>{badge}</Badge>}
    </Card>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: space.sm },
  headerRight: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  logo: { color: colors.text, fontFamily: fonts.displayHeavy, fontSize: 24, letterSpacing: 0.5 },
  avatarBtn: { padding: 0, borderRadius: 22, backgroundColor: 'transparent' },
  cards: { gap: space.md, paddingTop: space.sm },
  card: { minHeight: 142, flexDirection: 'row', alignItems: 'flex-end', padding: 18, borderRadius: 24, borderColor: colors.line, overflow: 'hidden' },
  watermark: { position: 'absolute', top: -18, right: -18, opacity: 0.1 },
  cardBody: { flex: 1, gap: 6 },
  cardBadge: { alignSelf: 'flex-start' },
  cardTitle: { color: colors.text, fontFamily: fonts.display, fontSize: 21, marginTop: 8 },
  cardSub: { color: colors.muted, fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  bottom: { flexDirection: 'row', gap: space.sm },
  bottomBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.sm, minHeight: 52, paddingVertical: 10 },
  bottomLabel: { color: colors.text, fontFamily: fonts.bodySemi, fontSize: 15 },
});
