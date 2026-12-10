import { normalizeWord } from '@lexfaceoff/game-core';

/** Indizi basati sulle lettere o sulla forma della parola, che nel gioco non vogliamo. */
const LETTER_PLAY =
  /\b(inizial[ie]|final[ie]|in mezzo|centrali|pari|dispari|vocal[ie]|consonant[ie]|anagramm\w*|letter[ae]|sillab\w*|met[aà] d[ie]l?|estrem[ie]|scambiat\w*|al contrario|rovesciat\w*|tronc\w*|abbreviat\w*|sigla)\b/i;

export const CLUE_MAX_CHARS = 90;
export const CLUE_MAX_WORDS = 14;

function tokens(text: string): string[] {
  return text
    .split(/[^\p{L}\p{N}']+/u)
    .flatMap((t) => t.split("'"))
    .map((t) => normalizeWord(t))
    .filter((t) => t.length > 0);
}

/** Radice usata per riconoscere parole della stessa famiglia (es. "libertà" → "liber"). */
export function stemOf(norm: string): string {
  if (norm.length <= 4) return norm;
  return norm.slice(0, Math.max(4, norm.length - 2));
}

/**
 * Controlli automatici su una definizione. Restituisce l'elenco dei problemi (vuoto se va bene).
 */
export function checkClue(clue: string, answer: string): string[] {
  const issues: string[] = [];
  const norm = normalizeWord(answer);
  const stem = stemOf(norm);
  const words = tokens(clue);

  if (normalizeWord(clue).includes(norm)) issues.push('contiene la risposta');
  else if (words.some((w) => w.length >= 4 && w.startsWith(stem)))
    issues.push('contiene una parola della stessa famiglia');
  if (LETTER_PLAY.test(clue)) issues.push('gioca sulle lettere');
  if (clue.length > CLUE_MAX_CHARS) issues.push('troppo lunga');
  if (words.length > CLUE_MAX_WORDS) issues.push('troppe parole');
  if (words.length < 2) issues.push('troppo corta');
  if (/\.\.\.|…/.test(clue)) issues.push('puntini di sospensione');
  if (/[_*]/.test(clue)) issues.push('caratteri non ammessi');
  return issues;
}

/** Vero se una definizione d'esempio (dai cruciverba, uso interno) va bene come modello di stile. */
export function isGoodStyleExample(clue: string, answer: string): boolean {
  const norm = normalizeWord(answer);
  if (norm.length < 4 || norm.length > 12) return false;
  if (/["«»“”()?!]/.test(clue)) return false;
  return checkClue(clue, answer).length === 0;
}
