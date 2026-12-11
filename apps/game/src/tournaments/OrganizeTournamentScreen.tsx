/**
 * "Organizza un torneo": name, format, friends to invite and time for each match.
 * The tournament starts later, from its screen, with the friends who joined.
 */
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Send } from 'lucide-react-native';
import {
  matchesPerPlayer, TOURNAMENT_MAX_PLAYERS, TOURNAMENT_MIN_PLAYERS, totalMatches, type TournamentFormat,
} from '@lexfaceoff/game-core';
import {
  Button, ChoiceCard, Label, ListRow, Muted, Notice, Screen, ScreenHeader, Segmented, TextField, Toggle,
} from '../components/ui';
import { colors, space } from '../theme';
import { ApiError, friendsOverview, type Friend } from '../game/api';
import { DURATION_DAYS, MATCH_HOURS, organizeTournament } from '../game/tournamentsApi';

const MIN_FRIENDS = TOURNAMENT_MIN_PLAYERS - 1;
const MAX_FRIENDS = TOURNAMENT_MAX_PLAYERS - 1;

export function OrganizeTournamentScreen({ onBack, onCreated }: { onBack: () => void; onCreated: (id: string) => void }) {
  const { t } = useTranslation();
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [name, setName] = useState('');
  const [format, setFormat] = useState<TournamentFormat>('round-robin');
  const [hours, setHours] = useState<(typeof MATCH_HOURS)[number]>(24);
  const [days, setDays] = useState<(typeof DURATION_DAYS)[number]>(7);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    friendsOverview().then((o) => setFriends(o.friends)).catch(() => setError(t('tournaments.online.error')));
  }, [t]);

  const players = picked.size + 1;
  const valid = !!name.trim() && picked.size >= MIN_FRIENDS && picked.size <= MAX_FRIENDS;
  const summary = useMemo(() => {
    if (players < TOURNAMENT_MIN_PLAYERS) return null;
    const total = totalMatches(format, players);
    const per = matchesPerPlayer(format, players);
    const perPlayer = format === 'round-robin'
      ? t('tournaments.perPlayer.round-robin', { count: per.max, total })
      : t('tournaments.perPlayer.knockout', { min: per.min, max: per.max, total });
    return t('tournaments.online.summary', { players, perPlayer });
  }, [format, players, t]);

  const toggle = (id: string) => setPicked((s) => {
    const next = new Set(s);
    if (next.has(id)) next.delete(id);
    else if (next.size < MAX_FRIENDS) next.add(id);
    return next;
  });

  const send = async () => {
    if (!valid) return;
    setBusy(true);
    setError(null);
    try {
      const { id } = await organizeTournament({
        name: name.trim(), format, invite: [...picked], ...(format === 'knockout' ? { matchHours: hours } : { durationDays: days }),
      });
      onCreated(id);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      setError(t(`tournaments.online.errors.${code}`, { defaultValue: t('tournaments.online.error') }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={(
      <Button variant="primary" size="lg" icon={Send} label={t('tournaments.online.send')} onPress={send} disabled={!valid} loading={busy} />
    )}>
      <ScreenHeader title={t('tournaments.online.organize')} onBack={onBack} />
      <Muted>{t('tournaments.online.organizeHint')}</Muted>

      <TextField label={t('tournaments.online.name')} value={name} onChangeText={(v) => setName(v.slice(0, 40))}
        placeholder={t('tournaments.online.namePlaceholder')} maxLength={40} />

      <Label>{t('tournaments.formatTitle')}</Label>
      {(['round-robin', 'knockout'] as const).map((f) => (
        <ChoiceCard key={f} title={t(`tournaments.format.${f}`)} subtitle={t(`tournaments.formatHint.${f}`)}
          selected={format === f} onPress={() => setFormat(f)} />
      ))}
      {format === 'knockout' && <Muted style={{ fontSize: 13 }}>{t('tournaments.online.seedingOnline')}</Muted>}

      <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' }}>
        <Label>{t('tournaments.online.friends')}</Label>
        <Muted style={{ fontSize: 13 }}>{t('tournaments.online.friendsCount', { count: picked.size, min: MIN_FRIENDS, max: MAX_FRIENDS })}</Muted>
      </View>
      {!friends && !error && <ActivityIndicator color={colors.accentText} />}
      {friends && friends.length < MIN_FRIENDS && <Notice>{t('tournaments.online.noFriends')}</Notice>}
      {friends?.map((f) => (
        <ListRow key={f.id} title={f.name} onPress={() => toggle(f.id)}
          right={<Toggle value={picked.has(f.id)} onChange={() => toggle(f.id)} label={f.name} />} />
      ))}

      {format === 'knockout' ? (
        <>
          <Label>{t('tournaments.online.matchTime')}</Label>
          <Segmented value={String(hours)} onChange={(v) => setHours(Number(v) as (typeof MATCH_HOURS)[number])}
            options={MATCH_HOURS.map((h) => ({ value: String(h), label: t('tournaments.online.hoursShort', { count: h }) }))} />
          <Muted style={{ fontSize: 13 }}>{t('tournaments.online.matchTimeHint')}</Muted>
        </>
      ) : (
        <>
          <Label>{t('tournaments.online.duration')}</Label>
          <Segmented value={String(days)} onChange={(v) => setDays(Number(v) as (typeof DURATION_DAYS)[number])}
            options={DURATION_DAYS.map((d) => ({ value: String(d), label: t('tournaments.online.daysShort', { count: d }) }))} />
          <Muted style={{ fontSize: 13 }}>{t('tournaments.online.durationHint')}</Muted>
        </>
      )}

      {summary && <Notice>{`${summary} ${t('tournaments.online.notForLevel')}`}</Notice>}
      {error && <Notice tone="error">{error}</Notice>}
    </Screen>
  );
}
