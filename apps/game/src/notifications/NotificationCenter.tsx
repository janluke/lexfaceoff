import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator, Animated, Easing, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { Bell, BellOff, X } from 'lucide-react-native';
import { useTranslation } from 'react-i18next';
import { DISMISSABLE, timeDistance, type AppNotification } from '@lexfaceoff/game-core';
import { Button, IconButton, Monogram, Notice } from '../components/ui';
import { accentGradient, colors, fonts, radius, space } from '../theme';
import type { Notifications, NotificationAction } from './useNotifications';
import { useReduceMotion } from './useReduceMotion';

/** Above this window width the panel is a popover under the bell instead of a full-width sheet. */
const POPOVER_MIN_WIDTH = 640;
const POPOVER_WIDTH = 400;
const BELL_SIZE = 44;
const useNative = Platform.OS !== 'web';

/** What the primary button of a notification does in the app (the host navigates). */
export type NotificationOpen = (n: AppNotification) => void;

/**
 * The bell with the number of new notifications, and the panel it opens.
 * In-place answers (accept a friend, ignore an invite) are handled here; anything that
 * leads to another screen closes the panel and calls `onOpen`.
 */
export function NotificationCenter({ notifications, onOpen }: { notifications: Notifications; onOpen: NotificationOpen }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<{ x: number; y: number } | null>(null);
  const bellRef = useRef<ComponentRef<typeof View>>(null);
  const { unread, markSeen, refresh } = notifications;

  const show = () => {
    bellRef.current?.measureInWindow((x, y, w, h) => setAnchor({ x: x + w, y: y + h }));
    setOpen(true);
    markSeen();
    void refresh();
  };
  const close = useCallback(() => setOpen(false), []);

  return (
    <>
      <View ref={bellRef} collapsable={false}>
        <BellButton unread={unread} onPress={show}
          label={unread ? t('notifications.bellUnread', { count: unread }) : t('notifications.bell')} />
      </View>
      <NotificationPanel visible={open} anchor={anchor} notifications={notifications} onClose={close}
        onOpen={(n) => { close(); onOpen(n); }} />
    </>
  );
}

function BellButton({ unread, onPress, label }: { unread: number; onPress: () => void; label: string }) {
  const reduce = useReduceMotion();
  const pop = useRef(new Animated.Value(1)).current;
  const swing = useRef(new Animated.Value(0)).current;
  const prev = useRef(unread);

  // Something new arrived: the badge pops and the bell swings once (no looping animation).
  useEffect(() => {
    const grew = unread > prev.current;
    prev.current = unread;
    if (!grew || reduce) return;
    pop.setValue(0.4);
    Animated.parallel([
      Animated.spring(pop, { toValue: 1, useNativeDriver: useNative, speed: 18, bounciness: 12 }),
      Animated.sequence([
        Animated.timing(swing, { toValue: 1, duration: 90, useNativeDriver: useNative }),
        Animated.timing(swing, { toValue: -1, duration: 120, useNativeDriver: useNative }),
        Animated.timing(swing, { toValue: 0, duration: 110, easing: Easing.out(Easing.quad), useNativeDriver: useNative }),
      ]),
    ]).start();
  }, [unread, reduce, pop, swing]);

  const rotate = swing.interpolate({ inputRange: [-1, 1], outputRange: ['-14deg', '14deg'] });
  return (
    <View>
      <Animated.View style={{ transform: [{ rotate }] }}>
        <IconButton icon={Bell} label={label} onPress={onPress} size={BELL_SIZE} />
      </Animated.View>
      {unread > 0 && (
        <Animated.View pointerEvents="none" style={[s.bellBadge, { transform: [{ scale: pop }] }]}>
          <LinearGradient colors={accentGradient} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
          <Text style={s.bellBadgeText}>{unread > 99 ? '99+' : unread}</Text>
        </Animated.View>
      )}
    </View>
  );
}

function NotificationPanel({ visible, anchor, notifications, onClose, onOpen }: {
  visible: boolean;
  anchor: { x: number; y: number } | null;
  notifications: Notifications;
  onClose: () => void;
  onOpen: NotificationOpen;
}) {
  const { t } = useTranslation();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const reduce = useReduceMotion();
  const popover = width >= POPOVER_MIN_WIDTH && !!anchor;
  const [mounted, setMounted] = useState(visible);
  const progress = useRef(new Animated.Value(0)).current;
  const now = useNow(visible);

  // Enter: drops from the top with a small bounce. Exit: quick fade and lift.
  useEffect(() => {
    if (visible) {
      setMounted(true);
      progress.setValue(0);
      const anim = reduce
        ? Animated.timing(progress, { toValue: 1, duration: 150, useNativeDriver: useNative })
        : Animated.spring(progress, { toValue: 1, useNativeDriver: useNative, speed: 16, bounciness: 7 });
      anim.start();
    } else if (mounted) {
      Animated.timing(progress, { toValue: 0, duration: 150, easing: Easing.in(Easing.quad), useNativeDriver: useNative })
        .start(() => setMounted(false));
    }
    // Only `visible` drives the animation; `mounted` and `reduce` are read at that moment.
  }, [visible]);

  const { items, loading, error, refresh } = notifications;
  const translateY = reduce ? 0 : progress.interpolate({ inputRange: [0, 1], outputRange: [-24, 0] });
  const opacity = progress.interpolate({ inputRange: [0, 0.6, 1], outputRange: [0, 1, 1] });

  const frame = popover
    ? { top: anchor!.y + space.sm, right: Math.max(space.lg, width - anchor!.x), width: POPOVER_WIDTH, maxHeight: Math.min(560, height - anchor!.y - space.xl), borderRadius: radius.xl }
    : { top: 0, left: 0, right: 0, paddingTop: insets.top, maxHeight: height * 0.85, borderBottomLeftRadius: radius.xl, borderBottomRightRadius: radius.xl };

  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <Animated.View style={[StyleSheet.absoluteFill, s.scrim, { opacity: progress }]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('notifications.close')} />
      </Animated.View>
      <Animated.View accessibilityViewIsModal style={[s.panel, frame, { opacity, transform: [{ translateY }] }]}>
        <View style={s.header}>
          <Text accessibilityRole="header" style={s.title}>{t('notifications.title')}</Text>
          {loading && items.length > 0 && <ActivityIndicator color={colors.muted} size="small" />}
          <IconButton icon={X} label={t('notifications.close')} onPress={onClose} size={40} />
        </View>
        {error && (
          <View style={{ paddingHorizontal: space.lg, paddingBottom: space.sm, gap: space.sm }}>
            <Notice tone="error">{t('notifications.error')}</Notice>
            <Button label={t('notifications.retry')} size="sm" variant="ghost" onPress={() => void refresh()} />
          </View>
        )}
        {loading && !items.length ? (
          <View style={s.empty}><ActivityIndicator color={colors.accentText} /></View>
        ) : !items.length && !error ? (
          <View style={s.empty}>
            <BellOff size={36} color={colors.muted} strokeWidth={1.8} />
            <Text style={s.emptyTitle}>{t('notifications.empty')}</Text>
            <Text style={s.emptyText}>{t('notifications.emptyText')}</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={s.list} accessibilityRole="list">
            {items.map((n) => (
              <NotificationRow key={n.id} n={n} now={now} onAct={notifications.act} onOpen={onOpen} />
            ))}
          </ScrollView>
        )}
      </Animated.View>
    </Modal>
  );
}

function NotificationRow({ n, now, onAct, onOpen }: {
  n: AppNotification; now: number; onAct: (n: AppNotification, a: NotificationAction) => Promise<void>; onOpen: NotificationOpen;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState<NotificationAction | null>(null);
  const [failed, setFailed] = useState(false);
  const run = async (a: NotificationAction) => {
    setBusy(a);
    setFailed(false);
    try {
      await onAct(n, a);
    } catch {
      setFailed(true);
      setBusy(null);
    }
  };

  const ago = timeDistance(Date.parse(n.at), now);
  const when = t(`notifications.ago.${ago.unit}`, { count: ago.count });
  const exp = n.expiresAt ? timeDistance(now, Date.parse(n.expiresAt)) : null;
  const expText: string | null = exp ? t(`notifications.expires.${exp.unit}`, { count: exp.count }) : null;
  // Under an hour left: the expiry turns red.
  const urgent = exp?.unit === 'now' || exp?.unit === 'minutes';
  const meta = expText ? `${when} · ${expText}` : when;
  const name = n.from?.name ?? n.title ?? '';
  const primary = primaryAction(n);

  return (
    <View style={[s.row, n.unread && s.rowUnread]} accessibilityLabel={`${name}. ${t(`notifications.kind.${n.kind}`, { title: n.title })}. ${meta}`}>
      <View style={s.rowTop}>
        <Monogram name={name} color={colors.accentText} size={40} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={s.name} numberOfLines={1}>{name}</Text>
          <Text style={s.what} numberOfLines={2}>{t(`notifications.kind.${n.kind}`, { title: n.title })}</Text>
          <Text style={s.meta}>
            {when}
            {expText ? <Text style={urgent ? s.urgent : undefined}>{` · ${expText}`}</Text> : null}
          </Text>
        </View>
        {n.unread && <View style={s.dot} accessibilityLabel={t('notifications.new')} />}
      </View>
      <View style={s.actions}>
        {n.kind === 'friend-request' ? (
          <>
            <Button label={t('notifications.action.accept')} size="sm" variant="primary" style={s.action}
              loading={busy === 'accept'} disabled={!!busy} onPress={() => void run('accept')} />
            <Button label={t('notifications.action.decline')} size="sm" variant="ghost" style={s.action}
              loading={busy === 'decline'} disabled={!!busy} onPress={() => void run('decline')} />
          </>
        ) : (
          <>
            {primary && <Button label={t(`notifications.action.${primary}`)} size="sm" variant="primary" style={s.action}
              disabled={!!busy} onPress={() => onOpen(n)} />}
            {DISMISSABLE.has(n.kind) && <Button label={t('notifications.action.dismiss')} size="sm" variant="ghost" style={s.action}
              loading={busy === 'dismiss'} disabled={!!busy} onPress={() => void run('dismiss')} />}
          </>
        )}
      </View>
      {failed && <Text style={s.error} accessibilityLiveRegion="polite">{t('notifications.actionError')}</Text>}
    </View>
  );
}

function primaryAction(n: AppNotification): 'join' | 'play' | 'open' | null {
  switch (n.kind) {
    case 'duel-invite': return 'join';
    case 'challenge-invite':
    case 'match-turn':
    case 'tournament-turn': return 'play';
    case 'tournament-invite': return 'open';
    default: return null;
  }
}

/** Current time, refreshed every 30 s while the panel is open (for "5 min ago", "expires in"). */
function useNow(active: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

const s = StyleSheet.create({
  bellBadge: {
    position: 'absolute', top: -4, right: -6, minWidth: 22, height: 22, paddingHorizontal: 6, borderRadius: 11, overflow: 'hidden',
    borderWidth: 2, borderColor: colors.bg, alignItems: 'center', justifyContent: 'center',
  },
  bellBadgeText: { color: colors.white, fontFamily: fonts.display, fontSize: 11 },
  scrim: { backgroundColor: colors.scrim },
  panel: {
    position: 'absolute', backgroundColor: colors.panel, borderWidth: 1, borderColor: colors.line, overflow: 'hidden',
    shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 24, shadowOffset: { width: 0, height: 12 }, elevation: 12,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md },
  title: { flex: 1, color: colors.text, fontFamily: fonts.display, fontSize: 20 },
  list: { paddingHorizontal: space.md, paddingBottom: space.lg, gap: space.sm },
  row: { backgroundColor: colors.panelHigh, borderRadius: radius.lg, padding: space.md, gap: space.md, borderWidth: 1, borderColor: 'transparent' },
  rowUnread: { borderColor: colors.accentLine },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md },
  name: { color: colors.text, fontFamily: fonts.bodySemi, fontSize: 16 },
  what: { color: colors.soft, fontFamily: fonts.body, fontSize: 14, lineHeight: 20 },
  meta: { color: colors.muted, fontFamily: fonts.body, fontSize: 12, marginTop: 2 },
  dot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.accentLine, marginTop: 6 },
  actions: { flexDirection: 'row', gap: space.sm, justifyContent: 'flex-end' },
  action: { minWidth: 96 },
  error: { color: colors.bad, fontFamily: fonts.body, fontSize: 13 },
  urgent: { color: colors.bad },
  empty: { alignItems: 'center', gap: space.sm, paddingHorizontal: space.xl, paddingTop: space.lg, paddingBottom: space.xl * 1.5 },
  emptyTitle: { color: colors.text, fontFamily: fonts.displaySemi, fontSize: 17, marginTop: space.sm },
  emptyText: { color: colors.muted, fontFamily: fonts.body, fontSize: 14, lineHeight: 20, textAlign: 'center' },
});
