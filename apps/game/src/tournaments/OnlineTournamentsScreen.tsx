/**
 * "Tornei online tra amici": organize a tournament, invitations, tournaments in progress
 * and past ones.
 */
import { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Clock, Mail, Plus, Trophy } from 'lucide-react-native';
import { Button, Label, ListRow, Muted, Notice, Screen, ScreenHeader, Segmented } from '../components/ui';
import { colors, space } from '../theme';
import { ApiError } from '../game/api';
import { listTournaments, type OnlineTournamentList, type OnlineTournamentSummary } from '../game/tournamentsApi';

/** "scade tra 5 ore". */
export function timeLeft(t: TFunction, iso: string, now = Date.now()): string {
  const mins = Math.max(1, Math.round((new Date(iso).getTime() - now) / 60_000));
  if (mins >= 48 * 60) return t('tournaments.online.left.days', { count: Math.round(mins / 1440) });
  return mins >= 60
    ? t('tournaments.online.left.hours', { count: Math.round(mins / 60) })
    : t('tournaments.online.left.minutes', { count: mins });
}

export function OnlineTournamentsScreen({ onBack, onOrganize, onOpen, onAccount }: {
  onBack: () => void;
  /** No account yet: open the profile sheet. */
  onAccount: () => void;
  onOrganize: () => void;
  onOpen: (id: string) => void;
}) {
  const { t } = useTranslation();
  const [data, setData] = useState<OnlineTournamentList | null>(null);
  const [error, setError] = useState<false | 'server' | 'account'>(false);
  const [tab, setTab] = useState<'current' | 'past'>('current');

  const load = useCallback(() => {
    listTournaments().then((d) => { setData(d); setError(false); })
      .catch((e) => setError(e instanceof ApiError && (e.status === 401 || e.status === 403) ? 'account' : 'server'));
  }, []);
  useEffect(() => {
    load();
    const id = setInterval(load, 30_000);
    return () => clearInterval(id);
  }, [load]);

  const fmt = (s: OnlineTournamentSummary) => t(`tournaments.format.${s.format}`);
  const subtitle = (s: OnlineTournamentSummary) => {
    if (s.status === 'open') return t('tournaments.online.waitingStart', { joined: s.players, pending: s.pending });
    if (s.status === 'finished') {
      return s.winnerName
        ? t('tournaments.online.pastRow', { winner: s.winnerName, rank: s.myRank ?? '–' })
        : t('tournaments.online.pastRowNoWinner', { rank: s.myRank ?? '–' });
    }
    if (s.toPlay > 0 && s.myDeadline) return t('tournaments.online.yourTurn', { count: s.toPlay, left: timeLeft(t, s.myDeadline) });
    return t('tournaments.online.waitingOthers', { format: fmt(s) });
  };

  const list = tab === 'current' ? data?.current : data?.past;
  return (
    <Screen>
      <ScreenHeader title={t('tournaments.onlineTitle')} onBack={onBack} />
      {error === 'account' ? (
        <>
          <Notice>{t('tournaments.needAccount')}</Notice>
          <Button variant="primary" size="lg" label={t('tournaments.signIn')} onPress={onAccount} />
        </>
      ) : <Button variant="primary" size="lg" icon={Plus} label={t('tournaments.online.organize')} onPress={onOrganize} />}
      {error === 'server' && <Notice tone="error">{t('tournaments.online.error')}</Notice>}
      {!data && !error && <ActivityIndicator color={colors.accentText} style={{ marginTop: space.xl }} />}

      {!!data?.invites.length && (
        <View style={{ gap: space.sm }}>
          <Label>{t('tournaments.online.invites')}</Label>
          {data.invites.map((s) => (
            <ListRow key={s.id} icon={Mail} title={s.name}
              subtitle={t('tournaments.online.invitedBy', { name: s.organizer.name, format: fmt(s) })} onPress={() => onOpen(s.id)} />
          ))}
        </View>
      )}

      {data && (
        <>
          <Segmented value={tab} onChange={setTab} options={[
            { value: 'current', label: t('tournaments.online.current') },
            { value: 'past', label: t('tournaments.online.past') },
          ]} />
          {list?.length ? list.map((s) => (
            <ListRow key={s.id} icon={s.toPlay > 0 ? Clock : Trophy} title={s.name} subtitle={subtitle(s)}
              badge={s.toPlay || undefined} onPress={() => onOpen(s.id)} />
          )) : (
            <Muted style={{ textAlign: 'center', marginTop: space.md }}>
              {tab === 'current' ? t('tournaments.online.noCurrent') : t('tournaments.online.noPast')}
            </Muted>
          )}
        </>
      )}
    </Screen>
  );
}
