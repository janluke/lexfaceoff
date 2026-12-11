import { ageOn } from '@lexfaceoff/game-core';

export interface BirthParts { day: string; month: string; year: string }

/** Day, month and year typed separately → "YYYY-MM-DD", or null if not a real past date. */
export function birthIso({ day, month, year }: BirthParts): string | null {
  if (!/^\d{1,2}$/.test(day) || !/^\d{1,2}$/.test(month) || !/^\d{4}$/.test(year)) return null;
  const iso = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  return ageOn(iso) === null ? null : iso;
}

/** "1990-01-31" → "31/01/1990" for display. */
export const formatBirth = (iso: string) => iso.split('-').reverse().join('/');
