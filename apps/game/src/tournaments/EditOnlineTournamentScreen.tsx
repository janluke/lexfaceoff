/**
 * The organizer edits an online tournament: the name at any time, the format (with its
 * timing) while no match has been played. Players are usernames and are not edited here.
 */
import { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Check, Lock } from 'lucide-react-native';
import type { TournamentFormat } from '@lexfaceoff/game-core';
import { Button, ChoiceCard, Label, ListRow, Muted, Notice, Screen, ScreenHeader, Segmented, TextField } from '../components/ui';
import { colors, space } from '../theme';
import { ApiError } from '../game/api';
import { DURATION_DAYS, editTournament, getTournament, MATCH_HOURS, type OnlineTournamentDetail } from '../game/tournamentsApi';

const NAME_MAX = 40;
type Hours = (typeof MATCH_HOURS)[number];
type Days = (typeof DURATION_DAYS)[number];

export function EditOnlineTournamentScreen({ id, onBack, onSaved }: { id: string; onBack: () => void; onSaved: () => void }) {
  const { t } = useTranslation();
  const [d, setD] = useState<OnlineTournamentDetail | null>(null);
  const [name, setName] = useState('');
  const [format, setFormat] = useState<TournamentFormat>('round-robin');
  const [hours, setHours] = useState<Hours>(24);
  const [days, setDays] = useState<Days>(7);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    getTournament(id).then((x) => {
      setD(x);
      setName(x.name);
      setFormat(x.format);
      if (x.matchHours && (MATCH_HOURS as readonly number[]).includes(x.matchHours)) setHours(x.matchHours as Hours);
      if (x.durationDays && (DURATION_DAYS as readonly number[]).includes(x.durationDays)) setDays(x.durationDays as Days);
    }).catch(() => setError(t('tournaments.online.error')));
  }, [id, t]);

  if (!d) {
    return (
      <Screen>
        <ScreenHeader title={t('tournaments.edit')} onBack={onBack} />
        {error ? <Notice tone="error">{error}</Notice> : <ActivityIndicator color={colors.accentText} style={{ marginTop: space.xl }} />}
      </Screen>
    );
  }

  const trimmed = name.trim().replace(/\s+/g, ' ');
  const formatChanged = format !== d.format;
  const valid = !!trimmed && (trimmed !== d.name || formatChanged);

  const save = async () => {
    if (!valid) return;
    setBusy(true);
    setError(null);
    try {
      await editTournament(d.id, {
        name: trimmed,
        ...(formatChanged ? { format, ...(format === 'knockout' ? { matchHours: hours } : { durationDays: days }) } : {}),
      });
      onSaved();
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      setError(t(`tournaments.online.errors.${code}`, { defaultValue: t('tournaments.online.error') }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen footer={(
      <Button variant="primary" size="lg" icon={Check} label={t('tournaments.saveChanges')} onPress={save} disabled={!valid} loading={busy} />
    )}>
      <ScreenHeader title={t('tournaments.edit')} onBack={onBack} />

      <TextField label={t('tournaments.online.name')} value={name} onChangeText={(v) => setName(v.slice(0, NAME_MAX))}
        placeholder={t('tournaments.online.namePlaceholder')} maxLength={NAME_MAX} />
      {!trimmed && <Notice tone="error">{t('tournaments.online.errors.name')}</Notice>}

      <View style={{ gap: space.sm }}>
        <Label>{t('tournaments.formatTitle')}</Label>
        {d.formatEditable ? (['round-robin', 'knockout'] as const).map((f) => (
          <ChoiceCard key={f} title={t(`tournaments.format.${f}`)} subtitle={t(`tournaments.formatHint.${f}`)}
            selected={format === f} onPress={() => setFormat(f)} />
        )) : (
          <>
            <ListRow icon={Lock} title={t(`tournaments.format.${d.format}`)} subtitle={t(`tournaments.formatHint.${d.format}`)} />
            <Muted style={{ fontSize: 13 }}>
              {t(d.status === 'finished' ? 'tournaments.formatLockedEnded' : 'tournaments.formatLocked')}
            </Muted>
          </>
        )}
      </View>

      {/* The timing belongs to the format: it is chosen again only when the format changes. */}
      {formatChanged && (format === 'knockout' ? (
        <View style={{ gap: space.sm }}>
          <Label>{t('tournaments.online.matchTime')}</Label>
          <Segmented value={String(hours)} onChange={(v) => setHours(Number(v) as Hours)}
            options={MATCH_HOURS.map((h) => ({ value: String(h), label: t('tournaments.online.hoursShort', { count: h }) }))} />
          <Muted style={{ fontSize: 13 }}>{t('tournaments.online.matchTimeHint')}</Muted>
        </View>
      ) : (
        <View style={{ gap: space.sm }}>
          <Label>{t('tournaments.online.duration')}</Label>
          <Segmented value={String(days)} onChange={(v) => setDays(Number(v) as Days)}
            options={DURATION_DAYS.map((x) => ({ value: String(x), label: t('tournaments.online.daysShort', { count: x }) }))} />
          <Muted style={{ fontSize: 13 }}>{t('tournaments.online.durationHint')}</Muted>
        </View>
      ))}
      {formatChanged && d.status === 'running' && <Notice>{t('tournaments.online.formatRestart')}</Notice>}

      {error && <Notice tone="error">{error}</Notice>}
    </Screen>
  );
}
