import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Link2 } from 'lucide-react-native';
import { Button, Card, ListRow, Monogram, Muted, Notice, Screen, ScreenHeader, Segmented } from '../components/ui';
import { colors, fonts, PLAYER_COLORS, space } from '../theme';
import { declineDuel, myDuels, type DuelItem, type MyDuels } from '../game/duels';
import { signed } from './RandomOpponentSection';

type Tab = 'toPlay' | 'waiting' | 'finished';

/** "Partite": duels in differita to play, waiting for the opponent, and finished. */
export function MatchesScreen({ initialTab, onPlay, onOpen, onChallenges, onBack }: {
  initialTab?: Tab;
  /** Start your game in a duel where it's your turn. */
  onPlay: (d: DuelItem) => void;
  /** Open a duel (results, word by word). */
  onOpen: (d: DuelItem) => void;
  /** Link challenges (several players, leaderboard): still reachable from here. */
  onChallenges?: () => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const [data, setData] = useState<MyDuels | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab | null>(initialTab ?? null);

  const load = useCallback(() => myDuels().then((d) => { setData(d); setError(null); }, (e: Error) => setError(e.message)), []);
  useEffect(() => {
    void load();
    const id = setInterval(() => void load(), 20_000);
    return () => clearInterval(id);
  }, [load]);

  // Open on the first tab that has something, unless asked otherwise.
  const current: Tab = tab ?? (data && !data.toPlay.length && data.waiting.length ? 'waiting' : 'toPlay');
  const items = data ? data[current] : [];
  const count = (k: Tab) => (data && k !== 'finished' && data[k].length ? ` · ${data[k].length}` : '');

  const decline = async (d: DuelItem) => {
    await declineDuel(d.id).catch(() => {});
    void load();
  };

  return (
    <Screen>
      <ScreenHeader title={t('duels.matches')} onBack={onBack} />
      <Segmented<Tab> value={current} onChange={setTab} options={[
        { value: 'toPlay', label: t('duels.tab.toPlay') + count('toPlay') },
        { value: 'waiting', label: t('duels.tab.waiting') + count('waiting') },
        { value: 'finished', label: t('duels.tab.finished') },
      ]} />
      {error && <Notice tone="error">{t('duels.loadError')}</Notice>}
      {!data && !error && <ActivityIndicator color={colors.accentText} style={{ marginTop: space.xl }} />}
      {data && !items.length && <Muted style={styles.empty}>{t(`duels.empty.${current}`)}</Muted>}
      {items.map((d) => (
        <DuelRow key={d.id} d={d} tab={current} t={t}
          onPlay={() => onPlay(d)} onDecline={d.kind === 'friend' ? () => void decline(d) : undefined} onOpen={() => onOpen(d)} />
      ))}
      {onChallenges && (
        <View style={{ marginTop: space.lg }}>
          <ListRow icon={Link2} title={t('duels.linkChallenges')} subtitle={t('duels.linkChallengesSub')} onPress={onChallenges} />
        </View>
      )}
    </Screen>
  );
}

function DuelRow({ d, tab, t, onPlay, onDecline, onOpen }: {
  d: DuelItem; tab: Tab; t: TFunction; onPlay: () => void; onDecline?: () => void; onOpen: () => void;
}) {
  const name = d.opponent?.name ?? t('duels.lookingFor');
  const title = d.opponent && d.kind === 'random' ? `${name} · ${t('duels.levelShort', { rating: d.opponent.rating })}` : name;
  const kind = t(d.kind === 'friend' ? 'duels.kindFriend' : 'duels.kindRandom');
  let detail = '';
  if (tab === 'toPlay') {
    detail = [d.them && t('duels.theyScored', { count: d.them.solved }), d.expiresAt && t('duels.expires', { when: when(d.expiresAt, t) })]
      .filter(Boolean).join(' · ');
  } else if (tab === 'waiting') {
    detail = d.inProgress ? t('duels.inProgress')
      : d.me?.abandoned && d.opponent ? t('duels.youAbandonedWait', { name: d.opponent.name })
        : d.opponent ? t('duels.youScoredWait', { count: d.me?.solved ?? 0, name: d.opponent.name })
          : t('duels.youScoredSearch', { count: d.me?.solved ?? 0 });
  } else if (d.status === 'declined') detail = t('duels.declined');
  else if (d.status === 'expired') detail = t('duels.expired');
  else if (d.status === 'cancelled') {
    detail = d.me?.abandoned && d.them?.abandoned ? t('duels.discarded')
      : d.me?.abandoned ? t('duels.discardedYou') : t('duels.discardedThem', { name: d.opponent?.name ?? '' });
  }
  else if (d.them?.abandoned && d.outcome === 'win') detail = t('duels.outcome.abandonedWin');
  else if (d.me?.abandoned && d.outcome === 'loss') detail = t('duels.outcome.abandonedLoss');
  else if (d.outcome && d.me && d.them) detail = t(`duels.outcome.${d.outcome}`, { me: d.me.solved, them: d.them.solved });

  return (
    <Card onPress={tab === 'finished' && d.status === 'finished' ? onOpen : undefined} accessibilityLabel={`${title}. ${kind}. ${detail}`}>
      <View style={styles.row}>
        <Monogram name={d.opponent?.name ?? '?'} size={44} color={d.opponent ? PLAYER_COLORS[1] : colors.muted} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.name} numberOfLines={1}>{title}</Text>
          <Muted style={styles.small} numberOfLines={1}>{kind}</Muted>
          {!!detail && <Text style={[styles.detail, tab === 'finished' && d.outcome && { color: outcomeColor(d.outcome) }]}>{detail}</Text>}
        </View>
        {tab === 'finished' && d.delta !== null && (
          <Text style={[styles.delta, { color: d.delta > 0 ? colors.good : d.delta < 0 ? colors.bad : colors.soft }]}
            accessibilityLabel={t('duels.deltaA11y', { delta: signed(d.delta) })}>{signed(d.delta)}</Text>
        )}
      </View>
      {tab === 'toPlay' && (
        <View style={styles.actions}>
          {onDecline && <Button label={t('duels.decline')} variant="ghost" size="sm" onPress={onDecline} />}
          <Button label={t('duels.play')} variant="primary" size="sm" onPress={onPlay} style={{ minWidth: 110 }} />
        </View>
      )}
    </Card>
  );
}

const outcomeColor = (o: NonNullable<DuelItem['outcome']>) => (o === 'win' ? colors.good : o === 'loss' ? colors.bad : colors.soft);

/** "oggi alle 18", "domani alle 9", "tra 3 giorni". */
export function when(iso: string, t: TFunction, now = new Date()): string {
  const d = new Date(iso);
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((day(d) - day(now)) / 86_400_000);
  const hour = String(d.getHours());
  if (days <= 0) return t('duels.when.today', { hour });
  if (days === 1) return t('duels.when.tomorrow', { hour });
  return t('duels.when.days', { count: days });
}

const styles = StyleSheet.create({
  empty: { textAlign: 'center', marginTop: space.xl },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  name: { color: colors.text, fontFamily: fonts.bodySemi, fontSize: 16 },
  small: { fontSize: 13 },
  detail: { color: colors.soft, fontFamily: fonts.bodyMedium, fontSize: 14 },
  delta: { fontFamily: fonts.display, fontSize: 18, fontVariant: ['tabular-nums'] },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: space.sm, marginTop: space.md },
});
