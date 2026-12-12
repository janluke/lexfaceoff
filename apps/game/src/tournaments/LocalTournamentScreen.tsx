/**
 * A tournament on this device: the next match with "Gioca", bracket or standings, and
 * "Concludi ora". Every match is a two-player split-screen duel; the app plays it and
 * calls back with the result, which is saved straight away.
 */
import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Flag, Pencil, Play, Trophy } from 'lucide-react-native';
import { nextMatch, playedMatches, standings, totalMatches, tournamentWinner } from '@lexfaceoff/game-core';
import { Body, Button, Card, IconButton, Label, Monogram, Muted, Notice, Screen, ScreenHeader, Title } from '../components/ui';
import { colors, fonts, PLAYER_COLORS, space } from '../theme';
import { endLocalTournament, type LocalTournament } from './local';
import { nameOf, roundLabel, Standings, TournamentView } from './TournamentView';

export function LocalTournamentScreen({ entry, onChange, onEdit, onPlay, onBack, onMenu }: {
  entry: LocalTournament;
  /** The tournament was saved with a change (ended early). */
  onChange: (entry: LocalTournament) => void;
  /** Opens the form to change names and, before the first match, the format. */
  onEdit: (entry: LocalTournament) => void;
  /** Play the match between `a` (starts, player 1 colour) and `b`. */
  onPlay: (entry: LocalTournament, match: { id: string; a: { id: string; name: string }; b: { id: string; name: string } }) => void;
  onBack: () => void;
  onMenu: () => void;
}) {
  const { t } = useTranslation();
  const [confirmEnd, setConfirmEnd] = useState(false);
  const tour = entry.t;
  const next = nextMatch(tour);
  const played = playedMatches(tour);
  const total = totalMatches(tour.format, tour.entrants.length);
  const title = t(`tournaments.format.${tour.format}`);
  const edit = <IconButton icon={Pencil} label={t('tournaments.edit')} size={40} onPress={() => onEdit(entry)} />;

  if (tour.ended) {
    const winner = tournamentWinner(tour);
    const rows = standings(tour);
    return (
      <Screen footer={<Button variant="primary" size="lg" label={t('tournaments.backToMenu')} onPress={onMenu} />}>
        <ScreenHeader title={title} onBack={onBack} right={edit} />
        <Card style={st.hero}>
          <Trophy size={40} color={colors.accentText} />
          <Title style={{ textAlign: 'center' }}>
            {winner ? t('tournaments.winner', { name: nameOf(tour, winner) }) : tour.ended === 'early' ? t('tournaments.endedEarly') : t('tournaments.tieAtTop')}
          </Title>
          <Muted>{tour.ended === 'early' ? t('tournaments.playedOf', { count: played, total }) : t('tournaments.complete')}</Muted>
        </Card>
        <Label>{t('tournaments.finalStandings')}</Label>
        <Standings tournament={tour} rows={rows} />
      </Screen>
    );
  }

  const end = async () => {
    setConfirmEnd(false);
    onChange(await endLocalTournament(entry));
  };

  return (
    <Screen footer={next && (
      <Button variant="primary" size="lg" icon={Play} label={t('tournaments.play')}
        onPress={() => onPlay(entry, {
          id: next.id,
          a: { id: next.a!, name: nameOf(tour, next.a) },
          b: { id: next.b!, name: nameOf(tour, next.b) },
        })} />
    )}>
      <ScreenHeader title={title} onBack={onBack} right={edit} />
      {next && (
        <Card style={st.hero} accessibilityLabel={`${t('tournaments.next')}: ${t('tournaments.versus', { a: nameOf(tour, next.a), b: nameOf(tour, next.b) })}`}>
          <Label style={{ marginTop: 0 }}>{`${t('tournaments.next')} · ${roundLabel(t, tour, next.round)}`}</Label>
          <View style={st.versus}>
            <Player name={nameOf(tour, next.a)} color={PLAYER_COLORS[0]} />
            <Text style={st.vs}>vs</Text>
            <Player name={nameOf(tour, next.b)} color={PLAYER_COLORS[1]} />
          </View>
          <Muted style={{ fontSize: 13 }}>
            {`${t('tournaments.firstToPlay', { name: nameOf(tour, next.a) })} · ${t('tournaments.progress', { n: played + 1, total })}`}
          </Muted>
          {tour.format === 'round-robin' && <Muted style={{ fontSize: 13, textAlign: 'center' }}>{t('tournaments.anyOrderLocal')}</Muted>}
        </Card>
      )}

      <TournamentView tournament={tour} highlight={next ? new Set([next.id]) : undefined}
        onPick={tour.format === 'round-robin' ? (m) => onPlay(entry, {
          id: m.id, a: { id: m.a!, name: nameOf(tour, m.a) }, b: { id: m.b!, name: nameOf(tour, m.b) },
        }) : undefined} />

      {confirmEnd ? (
        <View style={{ gap: space.sm }}>
          <Notice>{t('tournaments.endConfirm')}</Notice>
          <View style={st.row}>
            <Button style={{ flex: 1 }} label={t('tournaments.cancel')} onPress={() => setConfirmEnd(false)} />
            <Button style={{ flex: 1 }} variant="ghost" icon={Flag} label={t('tournaments.endConfirmYes')} onPress={() => void end()} />
          </View>
        </View>
      ) : (
        <Button variant="ghost" icon={Flag} label={t('tournaments.endNow')} onPress={() => setConfirmEnd(true)} />
      )}
    </Screen>
  );
}

function Player({ name, color }: { name: string; color: string }) {
  return (
    <View style={st.player}>
      <Monogram name={name} color={color} size={56} />
      <Body style={[st.playerName, { color }]} numberOfLines={1}>{name}</Body>
    </View>
  );
}

const st = StyleSheet.create({
  hero: { alignItems: 'center', gap: space.md, paddingVertical: space.xl },
  versus: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.lg, alignSelf: 'stretch' },
  vs: { color: colors.muted, fontFamily: fonts.display, fontSize: 16 },
  player: { flex: 1, alignItems: 'center', gap: space.sm, minWidth: 0 },
  playerName: { fontFamily: fonts.display, fontSize: 20, textAlign: 'center' },
  row: { flexDirection: 'row', gap: space.sm },
});
