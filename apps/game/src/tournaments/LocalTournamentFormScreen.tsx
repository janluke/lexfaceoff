/**
 * New tournament on this device (players, format, how long it will take), or changes to
 * an existing one: names can always be changed, the format only until the first match.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, View, type TextInputInstance } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Check, Lock, Plus, Trophy, X } from 'lucide-react-native';
import {
  canChangeFormat, matchesPerPlayer, TOURNAMENT_MAX_PLAYERS, TOURNAMENT_MIN_PLAYERS, totalMatches, type TournamentFormat,
} from '@lexfaceoff/game-core';
import { Button, ChoiceCard, IconButton, Label, ListRow, Muted, Notice, Screen, ScreenHeader, TextField } from '../components/ui';
import { space } from '../theme';
import { editLocalTournament, startLocalTournament, type LocalTournament } from './local';
import { formatDuration, LOCAL_MATCH_MINUTES, LONG_LOCAL_MATCHES } from './TournamentView';

const NAME_MAX = 20;

export function LocalTournamentFormScreen({ entry, initialNames = [], onBack, onDone }: {
  /** The tournament to change; absent to create a new one. */
  entry?: LocalTournament;
  /** New tournament: names to prefill (the two players' names from the settings). */
  initialNames?: string[];
  onBack: () => void;
  /** The tournament was created or saved. */
  onDone: (entry: LocalTournament) => void;
}) {
  const { t } = useTranslation();
  const editing = !!entry;
  // When editing, the players are fixed (same ids, in seed order): only their names change.
  const [names, setNames] = useState<string[]>(() => {
    if (entry) return entry.t.entrants.map((e) => e.name);
    const base = initialNames.filter((n) => n.trim()).slice(0, TOURNAMENT_MAX_PLAYERS);
    return [...base, ...Array.from({ length: Math.max(0, TOURNAMENT_MIN_PLAYERS - base.length) }, () => '')];
  });
  const [format, setFormat] = useState<TournamentFormat>(entry?.t.format ?? 'round-robin');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const inputs = useRef<(TextInputInstance | null)[]>([]);
  // Index of the field to focus after the next render ("Aggiungi giocatore" adds an empty one).
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  useEffect(() => {
    if (focusIndex === null) return;
    inputs.current[focusIndex]?.focus();
    setFocusIndex(null);
  }, [focusIndex]);
  const formatLocked = !!entry && !canChangeFormat(entry.t);

  const trimmed = names.map((n) => n.trim());
  const filled = trimmed.filter(Boolean);
  const duplicates = new Set(filled.map((n) => n.toLocaleLowerCase())).size !== filled.length;
  const n = filled.length;
  const missing = editing && filled.length !== names.length;
  const changed = !entry || format !== entry.t.format || entry.t.entrants.some((e, i) => e.name !== trimmed[i]);
  const valid = n >= TOURNAMENT_MIN_PLAYERS && n <= TOURNAMENT_MAX_PLAYERS && !duplicates && !missing && changed;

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

  const submit = async () => {
    if (!valid) return;
    setBusy(true);
    setError(false);
    try {
      onDone(entry
        ? await editLocalTournament(entry, Object.fromEntries(entry.t.entrants.map((e, i) => [e.id, trimmed[i]!])), format)
        : await startLocalTournament(format, filled));
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={(
      <Button variant="primary" size="lg" icon={editing ? Check : Trophy} label={t(editing ? 'tournaments.saveChanges' : 'tournaments.start')}
        onPress={submit} disabled={!valid} loading={busy} />
    )}>
      <ScreenHeader title={t(editing ? 'tournaments.edit' : 'tournaments.new')} onBack={onBack} />

      <View style={st.section}>
        <View style={st.labelRow}>
          <Label>{t('tournaments.players')}</Label>
          {!editing && <Muted style={{ fontSize: 13 }}>{t('tournaments.playersCount', { count: n, max: TOURNAMENT_MAX_PLAYERS })}</Muted>}
        </View>
        {names.map((name, i) => (
          <View key={i} style={st.row}>
            <View style={{ flex: 1 }}>
              <TextField
                ref={(el) => { inputs.current[i] = el; }}
                value={name}
                onChangeText={(v) => setNames((list) => list.map((x, j) => (j === i ? v.slice(0, NAME_MAX) : x)))}
                placeholder={t('tournaments.playerN', { n: i + 1 })}
                accessibilityLabel={t('tournaments.playerN', { n: i + 1 })}
                autoCapitalize="words"
                returnKeyType="next"
              />
            </View>
            {!editing && names.length > TOURNAMENT_MIN_PLAYERS && (
              <IconButton icon={X} label={t('tournaments.removePlayer', { name: name || t('tournaments.playerN', { n: i + 1 }) })}
                onPress={() => setNames((list) => list.filter((_, j) => j !== i))} />
            )}
          </View>
        ))}
        {!editing && names.length < TOURNAMENT_MAX_PLAYERS && (
          <Button variant="ghost" icon={Plus} label={t('tournaments.addPlayer')} onPress={() => {
            setNames((list) => [...list, '']);
            setFocusIndex(names.length);
          }} />
        )}
        {editing && <Muted style={{ fontSize: 13 }}>{t('tournaments.editPlayersHint')}</Muted>}
        {duplicates && <Notice tone="error">{t('tournaments.duplicateNames')}</Notice>}
        {missing && <Notice tone="error">{t('tournaments.emptyName')}</Notice>}
      </View>

      <View style={st.section}>
        <Label>{t('tournaments.formatTitle')}</Label>
        {formatLocked ? (
          <>
            <ListRow icon={Lock} title={t(`tournaments.format.${format}`)} subtitle={t(`tournaments.formatHint.${format}`)} />
            <Muted style={{ fontSize: 13 }}>{t(entry!.t.ended ? 'tournaments.formatLockedEnded' : 'tournaments.formatLocked')}</Muted>
          </>
        ) : (['round-robin', 'knockout'] as const).map((f) => (
          <ChoiceCard key={f} title={t(`tournaments.format.${f}`)} subtitle={t(`tournaments.formatHint.${f}`)}
            selected={format === f} onPress={() => setFormat(f)} />
        ))}

        {!formatLocked && (summary ? (
          <Notice>
            {summary.long
              ? `${summary.perText} ${t('tournaments.longWarning', { total: summary.total, time: summary.time })}`
              : `${summary.perText} ${t('tournaments.duration', { time: summary.time })}`}
          </Notice>
        ) : (
          <Notice>{t('tournaments.needPlayers', { min: TOURNAMENT_MIN_PLAYERS })}</Notice>
        ))}
        {!editing && format === 'knockout' && <Muted style={{ fontSize: 13 }}>{t('tournaments.seedingOffline')}</Muted>}
      </View>

      {error && <Notice tone="error">{t('tournaments.editError')}</Notice>}
    </Screen>
  );
}

const st = StyleSheet.create({
  section: { gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  labelRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
});
