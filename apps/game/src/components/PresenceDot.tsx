import { useEffect, useRef } from 'react';
import { Animated, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import type { FriendPresence } from '@lexfaceoff/game-core';
import { colors, fonts } from '../theme';
import { nativeDriver, prefersReducedMotion } from './motion';

const DOT: Record<FriendPresence['status'], string> = { online: colors.good, playing: colors.accentLine, offline: '#5B557D' };

/** Status dot: green online, violet in a live duel, grey offline. It pulses once when the friend comes online. */
export function PresenceDot({ status, size = 9 }: { status: FriendPresence['status']; size?: number }) {
  const pulse = useRef(new Animated.Value(0)).current;
  const prev = useRef(status);
  useEffect(() => {
    if (prev.current === 'offline' && status !== 'offline' && !prefersReducedMotion()) {
      pulse.setValue(0);
      Animated.timing(pulse, { toValue: 1, duration: 700, useNativeDriver: nativeDriver }).start();
    }
    prev.current = status;
  }, [status, pulse]);
  const color = DOT[status];
  return (
    <View style={{ width: size, height: size }}>
      <Animated.View pointerEvents="none" style={{
        position: 'absolute', left: 0, top: 0, width: size, height: size, borderRadius: size / 2, backgroundColor: color,
        opacity: pulse.interpolate({ inputRange: [0, 0.2, 1], outputRange: [0, 0.6, 0] }),
        transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 2.8] }) }],
      }} />
      <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: color }} />
    </View>
  );
}

/** "online", "in partita", "visto 2 ore fa": the line under a friend's name. */
export function PresenceLabel({ presence }: { presence?: FriendPresence }) {
  const { t } = useTranslation();
  const p = presence ?? { status: 'offline' as const };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
      <PresenceDot status={p.status} />
      <Text style={{ color: colors.soft, fontFamily: fonts.body, fontSize: 13 }}>{presenceText(t, p)}</Text>
    </View>
  );
}

export function presenceText(t: TFunction, p: FriendPresence, now = Date.now()): string {
  if (p.status === 'online') return t('presence.online');
  if (p.status === 'playing') return t('presence.playing');
  if (!p.lastSeen) return t('presence.offline');
  const min = Math.max(0, Math.round((now - Date.parse(p.lastSeen)) / 60_000));
  if (min < 1) return t('presence.justNow');
  if (min < 60) return t('presence.minutesAgo', { count: min });
  const h = Math.round(min / 60);
  if (h < 24) return t('presence.hoursAgo', { count: h });
  const d = Math.round(h / 24);
  return d === 1 ? t('presence.yesterday') : t('presence.daysAgo', { count: d });
}
