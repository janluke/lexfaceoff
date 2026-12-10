/**
 * Normalizzazione delle parole per il confronto.
 * Le regole dipendono dalla lingua: per ora solo italiano.
 */
export type Lang = 'it';

/** Minuscolo, senza accenti né caratteri non alfabetici. */
export function normalizeWord(input: string, _lang: Lang = 'it'): string {
  return input
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z]/g, '');
}

/** Distanza di Levenshtein (per tollerare piccoli errori del riconoscimento). */
export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const prev = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0]!;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j]!;
      prev[j] = Math.min(prev[j]! + 1, prev[j - 1]! + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length]!;
}
