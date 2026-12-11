/** Rules for the player profile, shared by the app (form validation) and the server (enforcement). */

/** Usernames: unique (case-insensitive), the only name other players ever see. */
export const USERNAME_MIN_LENGTH = 3;
export const USERNAME_MAX_LENGTH = 20;
const USERNAME_RE = /^[A-Za-z0-9](?:[A-Za-z0-9_.]*[A-Za-z0-9_])?$/;

/**
 * Avatar colors the player can choose from (the avatar is their initial on this color).
 * Only the keys live here; the app maps them to actual colors in its theme.
 */
export const AVATAR_COLORS = ['violet', 'fuchsia', 'rose', 'pink', 'olive', 'green', 'indigo', 'slate'] as const;
export type AvatarColor = (typeof AVATAR_COLORS)[number];

export const isAvatarColor = (v: unknown): v is AvatarColor => AVATAR_COLORS.includes(v as AvatarColor);

/** Deterministic fallback color for a user that has none stored yet. */
export function defaultAvatarColor(seed: string): AvatarColor {
  let h = 0;
  for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length]!;
}

/**
 * Trimmed username, or null if it breaks the rules: 3-20 characters, ASCII letters, digits,
 * underscore and dot; starts with a letter or digit, no trailing or repeated dots.
 * Uniqueness is case-insensitive and checked by the server ("Anna" and "anna" are the same).
 */
export function normalizeUsername(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const name = v.trim();
  if (name.length < USERNAME_MIN_LENGTH || name.length > USERNAME_MAX_LENGTH) return null;
  if (!USERNAME_RE.test(name) || name.includes('..')) return null;
  return name;
}

/** Key used for the uniqueness check. */
export const usernameKey = (name: string) => name.toLowerCase();

/** First letter of the name, uppercased, for the avatar. */
export function initialOf(name: string): string {
  const first = [...name.trim()][0];
  return first ? first.toLocaleUpperCase('it') : '?';
}
