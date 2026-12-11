import { useTranslation } from 'react-i18next';
import { Trophy, User, Users } from 'lucide-react-native';
import { Label, ListRow, Screen, ScreenHeader } from '../components/ui';
import type { Bests } from '../storage';
import type { Curve } from '@lexfaceoff/game-core';

/** "Gioca offline": everything that runs on this device only. */
export function OfflineScreen({ curve, bests, onSolo, onTwoPlayers, onTournament, onBack }: {
  curve: Curve;
  bests: Bests;
  onSolo: () => void;
  onTwoPlayers: () => void;
  /** Tournament on the same device: shown once that section exists. */
  onTournament?: () => void;
  onBack: () => void;
}) {
  const { t } = useTranslation();
  const best = bests[curve];
  return (
    <Screen>
      <ScreenHeader title={t('menu.offline')} onBack={onBack} />
      <Label>{t('offline.newMatch')}</Label>
      <ListRow icon={User} title={t('offline.solo')}
        subtitle={best ? t('offline.soloSubBest', { curve: t(`home.curve.${curve}`), count: best.solved }) : t('offline.soloSub')} onPress={onSolo} />
      <ListRow icon={Users} title={t('offline.two')} subtitle={t('offline.twoSub')} onPress={onTwoPlayers} />
      {onTournament && <ListRow icon={Trophy} title={t('offline.tournament')} subtitle={t('offline.tournamentSub')} onPress={onTournament} />}
    </Screen>
  );
}
