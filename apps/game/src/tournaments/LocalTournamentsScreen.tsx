/**
 * "Gioca offline → Torneo": tournaments in progress on this device (resume or delete),
 * finished ones, and the button for a new one (its form is a separate screen).
 */
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useTranslation } from 'react-i18next';
import { Plus, Trash2, Trophy } from 'lucide-react-native';
import { playedMatches, totalMatches, tournamentWinner } from '@lexfaceoff/game-core';
import { Button, IconButton, Label, ListRow, Muted, Notice, Screen, ScreenHeader } from '../components/ui';
import { space } from '../theme';
import { deleteLocalTournament, loadLocalTournaments, type LocalTournament } from './local';

export function LocalTournamentsScreen({ onBack, onOpen, onNew }: {
  onBack: () => void;
  /** Opens a tournament to resume it or see how it ended. */
  onOpen: (entry: LocalTournament) => void;
  /** Opens the form for a new tournament. */
  onNew: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [saved, setSaved] = useState<LocalTournament[] | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);

  useEffect(() => {
    void loadLocalTournaments().then(setSaved);
  }, []);
  const suspended = saved?.filter((e) => !e.t.ended) ?? [];
  const finished = saved?.filter((e) => e.t.ended) ?? [];

  const remove = async (id: string) => {
    await deleteLocalTournament(id);
    setConfirmDelete(null);
    setSaved(await loadLocalTournaments());
  };

  return (
    <Screen footer={<Button variant="primary" size="lg" icon={Plus} label={t('tournaments.new')} onPress={onNew} />}>
      <ScreenHeader title={t('tournaments.offlineTitle')} onBack={onBack} />

      <View style={{ gap: space.sm }}>
        <Label>{t('tournaments.suspended')}</Label>
        {saved && !suspended.length && <Muted style={st.empty}>{t('tournaments.noSuspended')}</Muted>}
        {suspended.map((e) => (
          <View key={e.id} style={{ gap: space.sm }}>
            <ListRow
              icon={Trophy}
              title={e.t.entrants.map((p) => p.name).join(', ')}
              subtitle={t('tournaments.suspendedRow', {
                format: t(`tournaments.format.${e.t.format}`), players: e.t.entrants.length,
                played: playedMatches(e.t), total: totalMatches(e.t.format, e.t.entrants.length),
              })}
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
        ))}
      </View>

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
  empty: { textAlign: 'center', marginVertical: space.md },
});
