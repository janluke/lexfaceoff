import { existsSync, readFileSync } from 'node:fs';
import { parseCsv } from './csv';
import { isGoodStyleExample } from './checks';
import { mulberry32, shuffle } from './random';

export interface StyleExample {
  clue: string;
  word: string;
}

/**
 * Esempi scritti per questo progetto, nello stile del gioco: definizioni chiare, brevi,
 * a volte con un tocco di arguzia, mai basate sulle lettere della parola.
 */
export const HOUSE_EXAMPLES: StyleExample[] = [
  { clue: 'Lo si apre quando piove', word: 'ombrello' },
  { clue: 'Il migliore amico dell\'uomo', word: 'cane' },
  { clue: 'Ci si dorme sopra', word: 'letto' },
  { clue: 'Gira intorno alla Terra', word: 'luna' },
  { clue: 'Lo è chi non ha paura di niente', word: 'coraggioso' },
  { clue: 'Si timbra prima di salire sull\'autobus', word: 'biglietto' },
  { clue: 'Lo si fa per non arrivare tardi', word: 'correre' },
  { clue: 'Il frutto che cadde in testa a Newton', word: 'mela' },
  { clue: 'Tiene unite le pagine di un quaderno', word: 'spirale' },
  { clue: 'Ha la gobba e attraversa il deserto', word: 'cammello' },
  { clue: 'Si festeggia ogni anno con le candeline', word: 'compleanno' },
  { clue: 'Si consulta per sapere che tempo farà', word: 'previsioni' },
  { clue: 'Si specchiava nella fonte fino a perdersi', word: 'narciso' },
  { clue: 'Lo si prova davanti a un precipizio', word: 'vertigine' },
  { clue: 'Nelle favole bacia il rospo', word: 'principessa' },
  { clue: 'Lento ma sicuro, porta la casa con sé', word: 'lumaca' },
  { clue: 'Lo fa il gallo all\'alba', word: 'cantare' },
  { clue: 'Strumento con cui l\'astronomo scruta il cielo', word: 'telescopio' },
];

/**
 * Esempi presi da un dataset di cruciverba non commerciale (uso interno: solo dentro il prompt,
 * mai copiati nei quiz né nella repo). Filtrati per togliere gli indizi sulle lettere.
 */
export function loadInternalExamples(path: string | undefined, count: number, seed: number): StyleExample[] {
  if (!path || count <= 0 || !existsSync(path)) return [];
  const rows = parseCsv(readFileSync(path, 'utf8'));
  const header = rows[0] ?? [];
  const ci = header.indexOf('clue');
  const ai = header.indexOf('answer');
  if (ci < 0 || ai < 0) return [];
  const good: StyleExample[] = [];
  for (const r of rows.slice(1)) {
    const clue = r[ci]?.trim();
    const word = r[ai]?.trim().toLowerCase();
    if (!clue || !word) continue;
    const nWords = clue.split(/\s+/).length;
    if (nWords < 3 || nWords > 10) continue;
    if (isGoodStyleExample(clue, word)) good.push({ clue, word });
  }
  return shuffle(good, mulberry32(seed)).slice(0, count);
}
