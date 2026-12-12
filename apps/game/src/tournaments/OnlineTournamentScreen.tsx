/**
 * One online tournament. Before it starts: who is in, join/decline for the invited,
 * start/cancel for the organizer. While it runs: your matches with their deadline and
 * "Gioca", then bracket or standings. Once over: the final standings.
 */
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Check, Pencil, Play, Radio, Trophy, X } from 'lucide-react-native';
import { Body, Button, Card, IconButton, Label, ListRow, Monogram, Muted, Notice, Screen, ScreenHeader, Title } from '../components/ui';
import { colors, space } from '../theme';
import { ApiError, getMe } from '../game/api';
import {
  cancelTournament, declineTournament, getTournament, joinTournament, startTournament, type OnlineTournamentDetail,
} from '../game/tournamentsApi';
import { nameOf, roundLabel, Standings, TournamentView } from './TournamentView';
import { timeLeft } from './OnlineTournamentsScreen';

export function OnlineTournamentScreen({ id, onBack, onEdit, onPlay, onLive }: {
  id: string;
  onBack: () => void;
  /** Organizer: change the name and, before the first match, the format. */
  onEdit: (id: string) => void;
  /** Play one of your matches (in differita, on the match's words). */
  onPlay: (tournamentId: string, matchId: string) => Promise<void> | void;
  /** Play it live instead: waiting room with the opponent, who gets an invite. */
  onLive: (tournamentId: string, matchId: string) => Promise<void> | void;
}) {
  const { t } = useTranslation();
  const [d, setD] = useState<OnlineTournamentDetail | null>(null);
  const [meId, setMeId] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);

  const load = useCallback(() => {
    getTournament(id).then((x) => { setD(x); setError(null); }).catch(() => setError(t('tournaments.online.error')));
  }, [id, t]);
  useEffect(() => {
    load();
    void getMe().then((m) => setMeId(m?.id));
    const iv = setInterval(load, 30_000);
    return () => clearInterval(iv);
  }, [load]);

  const act = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      load();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      setError(t(`tournaments.online.errors.${code}`, { defaultValue: t('tournaments.online.error') }));
    } finally {
      setBusy(null);
    }
  };

  if (!d) {
    return (
      <Screen>
        <ScreenHeader title={t('tournaments.onlineTitle')} onBack={onBack} />
        {error ? <Notice tone="error">{error}</Notice> : <ActivityIndicator color={colors.accentText} style={{ marginTop: space.xl }} />}
      </Screen>
    );
  }

  const joined = d.players.filter((p) => p.status === 'joined');
  const sub = `${t(`tournaments.format.${d.format}`)} · ${d.organizer.me ? t('tournaments.online.organizerYou') : t('tournaments.online.organizer', { name: d.organizer.name })}`;
  const tour = d.tournament;
  const mine = d.matches.filter((m) => !m.decided && meId && (m.a === meId || m.b === meId)).sort((x, y) => x.round - y.round);
  const rr = d.format === 'round-robin';
  const toPlay = mine.filter((m) => !(m.a === meId ? m.played.a : m.played.b));
  const firstToPlay = toPlay[0];

  let footer: ReactNode = null;
  if (d.status === 'open' && d.myStatus === 'invited') {
    footer = (
      <View style={st.row}>
        <Button style={{ flex: 1 }} variant="ghost" icon={X} label={t('tournaments.online.decline')} loading={busy === 'decline'}
          onPress={() => void act('decline', () => declineTournament(d.id))} />
        <Button style={{ flex: 2 }} variant="primary" icon={Check} label={t('tournaments.online.join')} loading={busy === 'join'}
          onPress={() => void act('join', () => joinTournament(d.id))} />
      </View>
    );
  } else if (d.status === 'open' && d.organizer.me) {
    footer = (
      <Button variant="primary" size="lg" icon={Play} label={t('tournaments.online.startNow')} disabled={joined.length < 3}
        loading={busy === 'start'} onPress={() => void act('start', () => startTournament(d.id))} />
    );
  } else if (d.status === 'running' && firstToPlay) {
    footer = <Button variant="primary" size="lg" icon={Play} label={t('tournaments.play')} loading={busy === 'play'}
      onPress={() => void act('play', async () => onPlay(d.id, firstToPlay.id))} />;
  }

  return (
    <Screen footer={footer}>
      <ScreenHeader title={d.name} onBack={onBack} right={d.organizer.me && d.status !== 'cancelled'
        ? <IconButton icon={Pencil} label={t('tournaments.edit')} size={40} onPress={() => onEdit(d.id)} /> : undefined} />
      <Muted>{sub}</Muted>
      {error && <Notice tone="error">{error}</Notice>}

      {d.status === 'cancelled' && <Notice>{t('tournaments.online.cancelled')}</Notice>}

      {d.status === 'open' && (
        <>
          {d.myStatus === 'joined' && !d.organizer.me && <Notice tone="good">{t('tournaments.online.joinedWait')}</Notice>}
          {d.organizer.me && (
            <Notice>{joined.length < 3 ? t('tournaments.online.tooFew') : t('tournaments.online.startHint', { count: joined.length })}</Notice>
          )}
          <Label>{t('tournaments.online.playersTitle')}</Label>
          <Card style={{ gap: space.sm }}>
            {d.players.map((p) => (
              <View key={p.id} style={st.player}>
                <Monogram name={p.name} size={36} color={p.status === 'joined' ? colors.accentText : colors.muted} />
                <Body style={{ flex: 1 }} numberOfLines={1}>{p.name}{p.me ? ` (${t('tournaments.you')})` : ''}</Body>
                <Muted style={{ fontSize: 13 }}>{t(`tournaments.online.status.${p.status}`)}</Muted>
              </View>
            ))}
          </Card>
          <Muted style={{ fontSize: 13 }}>{t(rr ? 'tournaments.online.deadlineRuleRR' : 'tournaments.online.deadlineRule')}</Muted>
          {d.organizer.me && (confirmCancel ? (
            <View style={{ gap: space.sm }}>
              <Notice tone="error">{t('tournaments.online.cancelConfirm')}</Notice>
              <View style={st.row}>
                <Button style={{ flex: 1 }} label={t('tournaments.cancel')} onPress={() => setConfirmCancel(false)} />
                <Button style={{ flex: 1 }} variant="ghost" icon={X} label={t('tournaments.online.cancelTournament')}
                  loading={busy === 'cancel'} onPress={() => void act('cancel', () => cancelTournament(d.id))} />
              </View>
            </View>
          ) : (
            <Button variant="ghost" icon={X} label={t('tournaments.online.cancelTournament')} onPress={() => setConfirmCancel(true)} />
          ))}
        </>
      )}

      {tour && d.status === 'finished' && (
        <>
          <Card style={st.hero}>
            <Trophy size={40} color={colors.accentText} />
            <Title style={{ textAlign: 'center' }}>
              {d.winner ? t('tournaments.winner', { name: nameOf(tour, d.winner) }) : t('tournaments.tieAtTop')}
            </Title>
            <Muted>{t('tournaments.complete')}</Muted>
          </Card>
          <Label>{t('tournaments.finalStandings')}</Label>
          <Standings tournament={tour} rows={d.standings ?? undefined} meId={meId} />
        </>
      )}

      {tour && d.status === 'running' && (
        <>
          <Label>{t('tournaments.online.yourMatches')}</Label>
          {mine.some((m) => !(m.a === meId ? m.played.a : m.played.b)) && <Muted style={{ fontSize: 13 }}>{t('tournaments.online.howToPlay')}</Muted>}
          {rr && d.endsAt && (
            <Notice>{t('tournaments.online.anyOrder', { left: timeLeft(t, d.endsAt) })}</Notice>
          )}
          {mine.length ? mine.map((m) => {
            const opp = nameOf(tour, m.a === meId ? m.b : m.a);
            const done = m.a === meId ? m.played.a : m.played.b;
            // Live only while nobody has played it in differita.
            const canLive = !m.played.a && !m.played.b;
            const plan = rr ? t('tournaments.online.suggestedDay', { day: roundLabel(t, tour, m.round) }) : `${roundLabel(t, tour, m.round)} · ${timeLeft(t, m.deadline)}`;
            return (
              <View key={m.id} style={{ gap: space.sm }}>
                <ListRow icon={done ? Check : m.liveOpen ? Radio : Play}
                  title={t('tournaments.youVs', { name: opp })}
                  subtitle={done ? t('tournaments.online.youPlayed', { name: opp }) : m.liveOpen ? t('tournaments.online.liveOpen') : plan}
                  onPress={done ? undefined : () => void act(`m-${m.id}`, async () => (m.liveOpen ? onLive(d.id, m.id) : onPlay(d.id, m.id)))}
                  right={!done && canLive && !m.liveOpen ? (
                    <Button size="sm" variant="secondary" icon={Radio} label={t('tournaments.online.live')}
                      accessibilityLabel={t('tournaments.online.liveA11y', { name: opp })} loading={busy === `live-${m.id}`}
                      onPress={() => void act(`live-${m.id}`, async () => onLive(d.id, m.id))} />
                  ) : undefined} />
              </View>
            );
          }) : <Muted>{t('tournaments.online.noMatchNow')}</Muted>}
          <TournamentView tournament={tour} meId={meId} highlight={new Set(mine.map((m) => m.id))} />
          <Muted style={{ fontSize: 13 }}>{`${t(rr ? 'tournaments.online.deadlineRuleRR' : 'tournaments.online.deadlineRule')} ${t('tournaments.online.notForLevel')}`}</Muted>
        </>
      )}
    </Screen>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', gap: space.sm },
  player: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 44 },
  hero: { alignItems: 'center', gap: space.md, paddingVertical: space.xl },
});
