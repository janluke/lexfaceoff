/** Rules for the player profile, shared by the app (form validation) and the server (enforcement). */

export const NAME_MIN_LENGTH = 2;
export const NAME_MAX_LENGTH = 20;

/**
 * Avatar colors the player can choose from (the avatar is their initial on this color).
 * Only the keys live here; the app maps them to actual colors in its theme.
 */
export const AVATAR_COLORS = ['violet', 'fuchsia', 'rose', 'coral', 'olive', 'green', 'indigo', 'slate'] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number];

export const isAvatarColor = (v: unknown): v is AvatarColor => AVATAR_COLORS.includes(v as AvatarColor);

/** Deterministic fallback color for a user that has none stored yet. */
export function defaultAvatarColor(seed: string): AvatarColor {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length]!;
}

/** Trims and collapses inner whitespace; null if the name is too short, too long or has control characters. */
export function normalizeName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const name = v.trim().replace(/\s+/g, ' ');
  if (/[\u0000-\u001f\u007f]/.test(name)) return null;
  const length = [...name].length;
  return length >= NAME_MIN_LENGTH && length <= NAME_MAX_LENGTH ? name : null;
}

/** First letter of the name, uppercased, for the avatar. */
export function initialOf(name: string): string {
  const first = [...name.trim()][0];
  return first ? first.toLocaleUpperCase('it') : '?';
}
