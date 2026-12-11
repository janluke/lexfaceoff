import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Animated, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Radio, Swords, Timer } from 'lucide-react-native';
import { ASYNC_RANGES } from '@lexfaceoff/game-core';
import { Button, Card, ChoiceCard, Label, Monogram, Muted, Notice, Screen, ScreenHeader, Segmented } from '../components/ui';
import { useEntrance } from '../components/motion';
import { colors, fonts, PLAYER_COLORS, space } from '../theme';
import { ApiError } from '../game/api';
import { onlinePlayers, type OnlinePlayer } from '../game/duels';
import { useLiveEvents } from '../live/live';
import { signed } from './RandomOpponentSection';

type Mode = 'live' | 'async';
type Filter = 'all' | `${(typeof ASYNC_RANGES)[number]}`;

/**
 * "Sfida un giocatore": players online now with their level (closest to yours first, filterable by range),
 * then in diretta (waiting room, video only between friends, doesn't count) or in differita (a proposal
 * they accept or decline; once accepted it can't be cancelled and it counts for the level).
 */
export function PlayersScreen({ onLive, onAsync, onBack }: {
  onLive: (p: OnlinePlayer) => Promise<void>;
  onAsync: (p: OnlinePlayer) => Promise<void>;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<Filter>('all');
  const [data, setData] = useState<{ rating: number; players: OnlinePlayer[] } | null>(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<OnlinePlayer | null>(null);
  const [mode, setMode] = useState<Mode>('async');
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    onlinePlayers(filter === 'all' ? null : Number(filter))
      .then((d) => { setData(d); setError(''); }, (e: Error) => setError(t('online.error', { error: e.message })));
  }, [filter, t]);
  useEffect(() => {
    load();
    const id = setInterval(load, 15_000);
    return () => clearInterval(id);
  }, [load]);
  useLiveEvents((e) => { if (e.t === 'friends') load(); });

  const go = async () => {
    if (!picked) return;
    setBusy(true);
    setError('');
    try {
      await (mode === 'async' ? onAsync(picked) : onLive(picked));
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      setError(code === 'already-challenged' ? t('players.already', { name: picked.name })
        : code === 'too-many' ? t('players.tooMany') : t('online.error', { error: (e as Error).message }));
    } finally {
      setBusy(false);
    }
  };

  if (picked) {
    return (
      <Screen footer={<Button label={t('players.go', { name: picked.name })} icon={Swords} variant="primary" size="lg" loading={busy} onPress={() => void go()} />}>
        <ScreenHeader title={t('onlineMenu.players')} onBack={() => { setPicked(null); setError(''); }} />
        <PlayerCard player={picked} myRating={data?.rating ?? null} t={t} />
        <Label>{t('players.how')}</Label>
        <ChoiceCard title={t('friendDuel.async')} subtitle={t('players.asyncSub')} selected={mode === 'async'}
          onPress={() => setMode('async')} right={<Timer size={20} color={colors.accentText} />} />
        <ChoiceCard title={t('friendDuel.live')} subtitle={t(picked.friend ? 'players.liveSubFriend' : 'players.liveSub')} selected={mode === 'live'}
          onPress={() => setMode('live')} right={<Radio size={20} color={colors.accentText} />} />
        {!!error && <Notice tone="error">{error}</Notice>}
      </Screen>
    );
  }

  return (
    <Screen>
      <ScreenHeader title={t('onlineMenu.players')} onBack={onBack} />
      <Muted>{t('players.intro')}</Muted>
      <Label>{t('players.filter')}</Label>
      <Segmented<Filter> value={filter} onChange={setFilter} options={[
        { value: 'all', label: t('players.all') },
        ...ASYNC_RANGES.map((r) => ({ value: `${r}` as Filter, label: t('players.range', { range: r }) })),
      ]} />
      {!data && !error && <ActivityIndicator color={colors.accentText} style={{ marginTop: space.xl }} />}
      {data && !data.players.length && <Muted style={styles.empty}>{t('players.empty')}</Muted>}
      {data?.players.map((p, i) => <PlayerRow key={p.id} player={p} index={i} t={t} onPress={() => setPicked(p)} />)}
      {!!error && <Notice tone="error">{error}</Notice>}
    </Screen>
  );
}

function PlayerRow({ player, index, t, onPress }: {
  player: OnlinePlayer; index: number; t: ReturnType<typeof useTranslation>['t']; onPress: () => void;
}) {
  const style = useEntrance(Math.min(index, 8) * 40);
  return (
    <Animated.View style={style}>
      <Card onPress={onPress} accessibilityLabel={`${player.name}, ${t('duels.levelShort', { rating: player.rating })}${player.friend ? `, ${t('players.friend')}` : ''}`}
        style={styles.row}>
        <Monogram name={player.name} color={PLAYER_COLORS[1]} size={44} />
        <View style={{ flex: 1, gap: 3 }}>
          <Text style={styles.name} numberOfLines={1}>{player.name}</Text>
          <Muted style={styles.small}>{player.friend ? `${t('duels.levelShort', { rating: player.rating })} · ${t('players.friend')}` : t('duels.levelShort', { rating: player.rating })}</Muted>
        </View>
        <Swords size={20} color={colors.muted} />
      </Card>
    </Animated.View>
  );
}

/** The chosen player: name, level and what a duel in differita would be worth. */
function PlayerCard({ player, myRating, t }: { player: OnlinePlayer; myRating: number | null; t: ReturnType<typeof useTranslation>['t'] }) {
  const diff = myRating === null ? null : player.rating - myRating;
  return (
    <Card style={styles.row}>
      <Monogram name={player.name} color={PLAYER_COLORS[1]} size={52} />
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={styles.big} numberOfLines={1}>{player.name}</Text>
        <Muted style={styles.small}>
          {t('duels.levelShort', { rating: player.rating })}{diff !== null ? ` (${signed(diff)})` : ''}{player.friend ? ` · ${t('players.friend')}` : ''}
        </Muted>
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  name: { color: colors.text, fontFamily: fonts.bodySemi, fontSize: 16 },
  big: { color: colors.text, fontFamily: fonts.display, fontSize: 20 },
  small: { fontSize: 13 },
  empty: { textAlign: 'center', marginTop: space.xl },
});
