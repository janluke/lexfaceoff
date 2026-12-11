import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Hash, ListChecks, Swords, Users } from 'lucide-react-native';
import { Label, ListRow, Screen, ScreenHeader } from '../components/ui';

/**
 * "Gioca online": duel with a friend (in diretta or in differita), the list of matches and
 * joining a room by code. `extra` is where the random-opponent section plugs in.
 */
export function OnlineMenuScreen({ toPlay, onPlayers, onFriendDuel, onMatches, onRoomCode, onBack, extra }: {
  /** Matches waiting for your turn (badge). */
  toPlay: number;
  /** "Sfida un giocatore": choose among the players online. */
  onPlayers: () => void;
  onFriendDuel: () => void;
  onMatches: () => void;
  onRoomCode: () => void;
  onBack: () => void;
  extra?: ReactNode;
}) {
  const { t } = useTranslation();
  return (
    <Screen>
      <ScreenHeader title={t('menu.online')} onBack={onBack} />
      {extra}
      <Label>{t('onlineMenu.friends')}</Label>
      <ListRow icon={Users} title={t('onlineMenu.players')} subtitle={t('onlineMenu.playersSub')} onPress={onPlayers} />
      <ListRow icon={Swords} title={t('onlineMenu.friendDuel')} subtitle={t('onlineMenu.friendDuelSub')} onPress={onFriendDuel} />
      <Label>{t('onlineMenu.yours')}</Label>
      <ListRow icon={ListChecks} title={t('onlineMenu.matches')} subtitle={t('onlineMenu.matchesSub')} badge={toPlay} onPress={onMatches} />
      <ListRow icon={Hash} title={t('onlineMenu.code')} subtitle={t('onlineMenu.codeSub')} onPress={onRoomCode} />
    </Screen>
  );
}
