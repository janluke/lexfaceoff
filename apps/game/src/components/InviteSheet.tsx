import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Swords } from 'lucide-react-native';
import type { LiveInvite } from '@lexfaceoff/game-core';
import { closeInvite } from '../game/api';
import { useLiveEvents } from '../live/live';
import { colors, CONTENT_MAX_WIDTH, fonts, radius, space } from '../theme';
import { Button, Monogram } from './ui';
import { nativeDriver, prefersReducedMotion } from './motion';

/** A live-duel invite older than this is not shown any more (the server stops listing it too). */
const MAX_AGE_MS = 15 * 60_000;

/**
 * Real-time invite to a live duel, shown on top of any screen (except during a match): who invites you,
 * "Rifiuta" (they are told right away) or "Accetta" (straight into the waiting room).
 */
export function InviteSheet({ suppressed, onAccept }: { suppressed?: boolean; onAccept: (invite: LiveInvite) => void }) {
  const { t } = useTranslation();
  const [queue, setQueue] = useState<LiveInvite[]>([]);
  const [busy, setBusy] = useState(false);
  const y = useRef(new Animated.Value(0)).current;

  useLiveEvents((e) => {
    if (e.t === 'invite' && e.invite.kind === 'duel') {
      setQueue((q) => [...q.filter((i) => i.id !== e.invite.id), e.invite]);
    } else if (e.t === 'invite-closed') {
      setQueue((q) => q.filter((i) => i.id !== e.id));
    }
  });

  const current = queue.find((i) => Date.now() - Date.parse(i.at) < MAX_AGE_MS) ?? null;
  const visible = !!current && !suppressed;

  useEffect(() => {
    Animated.timing(y, {
      toValue: visible ? 1 : 0, duration: prefersReducedMotion() ? 0 : 280,
      easing: Easing.out(Easing.back(1.2)), useNativeDriver: nativeDriver,
    }).start();
  }, [visible, y]);

  if (!current) return null;
  const answer = async (action: 'accept' | 'decline') => {
    setBusy(true);
    try {
      await closeInvite(current.id, action).catch(() => {});
      setQueue((q) => q.filter((i) => i.id !== current.id));
      if (action === 'accept') onAccept(current);
    } finally {
      setBusy(false);
    }
  };

  return (
    <View pointerEvents={visible ? 'box-none' : 'none'} style={s.wrap}>
      <Animated.View accessibilityViewIsModal accessibilityLiveRegion="assertive" style={[s.sheet, {
        opacity: y,
        transform: [{ translateY: y.interpolate({ inputRange: [0, 1], outputRange: [40, 0] }) }],
      }]}>
        <View style={s.head}>
          <Monogram name={current.from.name} color={colors.accentText} size={52} />
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={s.title} numberOfLines={2}>{t('invite.title', { name: current.from.name })}</Text>
            <Text style={s.sub}>{t('invite.sub')}</Text>
          </View>
          <Swords size={24} color={colors.accentText} />
        </View>
        <View style={s.actions}>
          <Button label={t('invite.decline')} variant="secondary" style={{ flex: 1 }} disabled={busy} onPress={() => void answer('decline')} />
          <Button label={t('invite.accept')} variant="primary" style={{ flex: 1 }} disabled={busy} onPress={() => void answer('accept')} />
        </View>
      </Animated.View>
    </View>
  );
}

const s = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, justifyContent: 'flex-end', alignItems: 'center', padding: space.lg },
  sheet: {
    width: '100%', maxWidth: CONTENT_MAX_WIDTH, backgroundColor: colors.panelHigh, borderRadius: radius.xl, padding: space.lg, gap: space.lg,
    borderWidth: 1, borderColor: colors.accentLine, shadowColor: '#000', shadowOpacity: 0.5, shadowRadius: 24, shadowOffset: { width: 0, height: 8 }, elevation: 12,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  title: { color: colors.text, fontFamily: fonts.display, fontSize: 18 },
  sub: { color: colors.soft, fontFamily: fonts.body, fontSize: 13 },
  actions: { flexDirection: 'row', gap: space.sm },
});
