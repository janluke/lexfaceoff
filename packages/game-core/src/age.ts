/** Età minima per il video tra amici. */
export const VIDEO_MIN_AGE = 18;

/** Età in anni compiuti da una data "AAAA-MM-GG", o null se la data non è valida. */
export function ageOn(birthDate: string | null | undefined, today: Date = new Date()): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate ?? '');
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  let age = today.getUTCFullYear() - y;
  if (today.getUTCMonth() + 1 < mo || (today.getUTCMonth() + 1 === mo && today.getUTCDate() < d)) age--;
  return age >= 0 && age < 130 ? age : null;
}

export const isAdult = (birthDate: string | null | undefined, today?: Date) => (ageOn(birthDate, today) ?? 0) >= VIDEO_MIN_AGE;
