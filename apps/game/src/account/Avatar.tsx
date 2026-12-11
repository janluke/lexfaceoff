import { defaultAvatarColor, isAvatarColor, normalizeUsername } from '@lexfaceoff/game-core';
import { Monogram } from '../components/ui';
import { avatarColors } from '../theme';
import type { Me } from '../game/api';

/** Hex colour of a player's avatar (their stored choice, or a stable default). */
export const avatarHex = (me: Pick<Me, 'id' | 'avatarColor'>) =>
  avatarColors[isAvatarColor(me.avatarColor) ? me.avatarColor : defaultAvatarColor(me.id)];

/** The player's avatar: their initial on the colour they chose. */
export function Avatar({ me, size = 44 }: { me: Pick<Me, 'id' | 'name' | 'avatarColor'>; size?: number }) {
  // A Google account shows "?" until the player picks a username (the placeholder starts with "~").
  return <Monogram name={normalizeUsername(me.name) ? me.name : '?'} color={avatarHex(me)} size={size} />;
}
