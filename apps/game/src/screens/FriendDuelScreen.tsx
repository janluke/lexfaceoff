import { useCallback, useEffect, useState } from 'react';
import { Animated, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Radio, Swords, Timer, UserPlus } from 'lucide-react-native';
import { Button, Card, ChoiceCard, Label, Monogram, Muted, Notice, Screen, ScreenHeader } from '../components/ui';
import { PresenceLabel } from '../components/PresenceDot';
import { useEntrance } from '../components/motion';
import { colors, fonts, space } from '../theme';
import { friendsOverview, type Friend } from '../game/api';
import { live, useLiveEvents, usePresence } from '../live/live';

type Mode = 'live' | 'async';

/**
 * "Duello con un amico": pick the friend (online ones first), then in diretta (waiting room, optional video)
 * or in differita (same words, each when they like). `onAsync` is absent until the in-differita duel exists.
 */
export function FriendDuelScreen({ initialFriend, onLive, onAsync, onFriends, onBack }: {
  initialFriend?: Friend;
  onLive: (f: Friend) => Promise<void>;
  onAsync?: (f: Friend) => Promise<void>;
  onFriends: () => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [picked, setPicked] = useState<Friend | null>(initialFriend ?? null);
  const [mode, setMode] = useState<Mode>('live');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const presence = usePresence();

  const load = useCallback(() => {
    friendsOverview().then((o) => setFriends(o.friends), (e: Error) => setError(t('online.error', { error: e.message })));
  }, [t]);
  useEffect(load, [load]);
  useLiveEvents((e) => { if (e.t === 'friends') load(); });
  useEffect(() => live.sync(), []);

  const statusOf = (f: Friend) => presence[f.id] ?? f.presence;
  const online = (f: Friend) => (statusOf(f)?.status ?? 'offline') !== 'offline';

  const go = async () => {
    if (!picked) return;
    setBusy(true);
    setError('');
    try {
      await (mode === 'async' && onAsync ? onAsync(picked) : onLive(picked));
    } catch (e) {
      setError(t('online.error', { error: (e as Error).message }));
    } finally {
      setBusy(false);
    }
  };

  if (picked) {
    const p = statusOf(picked);
    return (
      <Screen footer={<Button label={t('friendDuel.go', { name: picked.name })} icon={Swords} variant="primary" size="lg" loading={busy} onPress={() => void go()} />}>
        <ScreenHeader title={t('onlineMenu.friendDuel')} onBack={initialFriend ? onBack : () => setPicked(null)} />
        <Card style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
          <Monogram name={picked.name} color={colors.accentText} size={52} />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={{ color: colors.text, fontFamily: fonts.display, fontSize: 20 }}>{picked.name}</Text>
            <PresenceLabel presence={p} />
          </View>
        </Card>
        <Label>{t('friendDuel.how')}</Label>
        <ChoiceCard title={t('friendDuel.live')} selected={mode === 'live'} onPress={() => setMode('live')}
          subtitle={online(picked) ? t('friendDuel.liveSub') : t('friendDuel.liveSubOffline', { name: picked.name })}
          right={<Radio size={20} color={colors.accentText} />} />
        {onAsync && (
          <ChoiceCard title={t('friendDuel.async')} subtitle={t('friendDuel.asyncSub')} selected={mode === 'async'}
            onPress={() => setMode('async')} right={<Timer size={20} color={colors.accentText} />} />
        )}
        {!!error && <Notice tone="error">{error}</Notice>}
      </Screen>
    );
  }

  const sorted = [...(friends ?? [])].sort((a, b) => Number(online(b)) - Number(online(a)) || a.name.localeCompare(b.name));
  return (
    <Screen>
      <ScreenHeader title={t('onlineMenu.friendDuel')} onBack={onBack} />
      <Muted>{t('friendDuel.pick')}</Muted>
      {friends && !friends.length && (
        <Card style={{ gap: space.md, alignItems: 'flex-start' }}>
          <Muted>{t('friendDuel.noFriends')}</Muted>
          <Button label={t('friendDuel.addFriends')} icon={UserPlus} variant="secondary" onPress={onFriends} />
        </Card>
      )}
      {sorted.map((f, i) => <FriendRow key={f.id} friend={f} index={i} presence={statusOf(f)} onPress={() => setPicked(f)} />)}
      {!!error && <Notice tone="error">{error}</Notice>}
    </Screen>
  );
}

function FriendRow({ friend, index, presence, onPress }: {
  friend: Friend; index: number; presence: Friend['presence']; onPress: () => void;
}) {
  const style = useEntrance(Math.min(index, 8) * 50);
  return (
    <Animated.View style={style}>
      <Card onPress={onPress} accessibilityLabel={friend.name} style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
        <Monogram name={friend.name} color={colors.accentText} size={44} />
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={{ color: colors.text, fontFamily: fonts.bodySemi, fontSize: 16 }}>{friend.name}</Text>
          <PresenceLabel presence={presence} />
        </View>
        <Swords size={20} color={colors.muted} />
      </Card>
    </Animated.View>
  );
}
