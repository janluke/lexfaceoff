/**
 * "Gioca offline → Torneo": tournaments in progress on this device at the top (resume or
 * delete), then the form for a new one (players, format, how long it will take).
 */
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Plus, Trash2, Trophy, X } from 'lucide-react-native';
import {
  matchesPerPlayer, TOURNAMENT_MAX_PLAYERS, TOURNAMENT_MIN_PLAYERS, totalMatches, tournamentWinner, type TournamentFormat,
} from '@lexfaceoff/game-core';
import {
  Button, ChoiceCard, IconButton, Label, ListRow, Muted, Notice, Screen, ScreenHeader, TextField,
} from '../components/ui';
import { space } from '../theme';
import { deleteLocalTournament, loadLocalTournaments, startLocalTournament, type LocalTournament } from './local';
import { formatDuration, LOCAL_MATCH_MINUTES, LONG_LOCAL_MATCHES } from './TournamentView';

export function LocalTournamentsScreen({ initialNames = [], onBack, onOpen }: {
  /** Names to prefill (the two players' names from the settings). */
  initialNames?: string[];
  onBack: () => void;
  /** Opens a tournament (resumed or just created). */
  onOpen: (entry: LocalTournament) => void;
}) {
  const { t, i18n } = useTranslation();
  const [saved, setSaved] = useState<LocalTournament[] | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [names, setNames] = useState<string[]>(() => {
    const base = initialNames.filter((n) => n.trim()).slice(0, TOURNAMENT_MAX_PLAYERS);
    return [...base, ...Array.from({ length: Math.max(0, TOURNAMENT_MIN_PLAYERS - base.length) }, () => '')];
  });
  const [format, setFormat] = useState<TournamentFormat>('round-robin');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void loadLocalTournaments().then(setSaved);
  }, []);
  const suspended = saved?.filter((e) => !e.t.ended) ?? [];
  const finished = saved?.filter((e) => e.t.ended) ?? [];

  const filled = names.map((n) => n.trim()).filter(Boolean);
  const duplicates = new Set(filled.map((n) => n.toLocaleLowerCase())).size !== filled.length;
  const n = filled.length;
  const valid = n >= TOURNAMENT_MIN_PLAYERS && n <= TOURNAMENT_MAX_PLAYERS && !duplicates;

  const summary = useMemo(() => {
    if (n < TOURNAMENT_MIN_PLAYERS) return null;
    const total = totalMatches(format, n);
    const per = matchesPerPlayer(format, n);
    const perText = format === 'round-robin'
      ? t('tournaments.perPlayer.round-robin', { count: per.max, total })
      : t('tournaments.perPlayer.knockout', { min: per.min, max: per.max, total });
    const time = formatDuration(t, total * LOCAL_MATCH_MINUTES);
    return { perText, time, total, long: format === 'round-robin' && total >= LONG_LOCAL_MATCHES };
  }, [format, n, t]);

  const start = async () => {
    if (!valid) return;
    setBusy(true);
    try {
      onOpen(await startLocalTournament(format, filled));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    await deleteLocalTournament(id);
    setConfirmDelete(null);
    setSaved(await loadLocalTournaments());
  };

  return (
    <Screen footer={(
      <Button variant="primary" size="lg" icon={Trophy} label={t('tournaments.start')} onPress={start} disabled={!valid} loading={busy} />
    )}>
      <ScreenHeader title={t('tournaments.offlineTitle')} onBack={onBack} />

      {suspended.length > 0 && (
        <View style={{ gap: space.sm }}>
          <Label>{t('tournaments.suspended')}</Label>
          {suspended.map((e) => {
            const played = e.t.matches.filter((m) => m.result && !m.bye).length;
            const total = totalMatches(e.t.format, e.t.entrants.length);
            return (
              <View key={e.id} style={{ gap: space.sm }}>
                <ListRow
                  icon={Trophy}
                  title={e.t.entrants.map((p) => p.name).join(', ')}
                  subtitle={t('tournaments.suspendedRow', { format: t(`tournaments.format.${e.t.format}`), players: e.t.entrants.length, played, total })}
                  onPress={() => onOpen(e)}
                  right={<IconButton icon={Trash2} label={t('tournaments.delete')} size={40} onPress={() => setConfirmDelete(e.id)} />}
                />
                {confirmDelete === e.id && (
                  <View style={{ gap: space.sm }}>
                    <Notice tone="error">{t('tournaments.deleteConfirm')}</Notice>
                    <View style={st.row}>
                      <Button style={{ flex: 1 }} label={t('tournaments.cancel')} onPress={() => setConfirmDelete(null)} />
                      <Button style={{ flex: 1 }} variant="ghost" icon={Trash2} label={t('tournaments.delete')} onPress={() => void remove(e.id)} />
                    </View>
                  </View>
                )}
              </View>
            );
          })}
          <Label>{t('tournaments.new')}</Label>
        </View>
      )}

      <View style={st.labelRow}>
        <Label>{t('tournaments.players')}</Label>
        <Muted style={{ fontSize: 13 }}>{t('tournaments.playersCount', { count: n, max: TOURNAMENT_MAX_PLAYERS })}</Muted>
      </View>
      {names.map((name, i) => (
        <View key={i} style={st.row}>
          <View style={{ flex: 1 }}>
            <TextField
              value={name}
              onChangeText={(v) => setNames((list) => list.map((x, j) => (j === i ? v.slice(0, 20) : x)))}
              placeholder={t('tournaments.playerN', { n: i + 1 })}
              accessibilityLabel={t('tournaments.playerN', { n: i + 1 })}
              autoCapitalize="words"
              returnKeyType="next"
            />
          </View>
          {names.length > TOURNAMENT_MIN_PLAYERS && (
            <IconButton icon={X} label={t('tournaments.removePlayer', { name: name || t('tournaments.playerN', { n: i + 1 }) })}
              onPress={() => setNames((list) => list.filter((_, j) => j !== i))} />
          )}
        </View>
      ))}
      {names.length < TOURNAMENT_MAX_PLAYERS && (
        <Button variant="ghost" icon={Plus} label={t('tournaments.addPlayer')} onPress={() => setNames((list) => [...list, ''])} />
      )}
      {duplicates && <Notice tone="error">{t('tournaments.duplicateNames')}</Notice>}

      <Label>{t('tournaments.formatTitle')}</Label>
      {(['round-robin', 'knockout'] as const).map((f) => (
        <ChoiceCard key={f} title={t(`tournaments.format.${f}`)} subtitle={t(`tournaments.formatHint.${f}`)}
          selected={format === f} onPress={() => setFormat(f)} />
      ))}

      {summary ? (
        <Notice>
          {summary.long
            ? `${summary.perText} ${t('tournaments.longWarning', { total: summary.total, time: summary.time })}`
            : `${summary.perText} ${t('tournaments.duration', { time: summary.time })}`}
        </Notice>
      ) : (
        <Notice>{t('tournaments.needPlayers', { min: TOURNAMENT_MIN_PLAYERS })}</Notice>
      )}
      {format === 'knockout' && <Muted style={{ fontSize: 13 }}>{t('tournaments.seedingOffline')}</Muted>}

      {finished.length > 0 && (
        <View style={{ gap: space.sm }}>
          <Label>{t('tournaments.finished')}</Label>
          {finished.map((e) => {
            const winner = tournamentWinner(e.t);
            const when = new Date(e.updatedAt).toLocaleDateString(i18n.language, { day: 'numeric', month: 'long' });
            return (
              <ListRow key={e.id} icon={Trophy} title={e.t.entrants.map((p) => p.name).join(', ')} onPress={() => onOpen(e)}
                subtitle={`${winner ? t('tournaments.winnerShort', { name: e.t.entrants.find((p) => p.id === winner)!.name }) : e.t.ended === 'early' ? t('tournaments.endedEarly') : t('tournaments.tieAtTop')} · ${t(`tournaments.format.${e.t.format}`)} · ${when}`} />
            );
          })}
        </View>
      )}
    </Screen>
  );
}

const st = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  labelRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
});
