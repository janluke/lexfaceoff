import type { Deck, GameQuiz } from './match-state';
import { seededRandom } from './reveal';

/** Curve di difficoltà: livello (1–5) della parola in posizione `i` della partita. */
export type Curve = 'facile' | 'progressiva' | 'difficile';

export const CURVES: Record<Curve, (i: number) => number> = {
  // Parole 1–2 di livello 1, 3–4 di livello 2, poi 3, 4 e da lì sempre 5.
  progressiva: (i) => Math.min(5, 1 + Math.floor(i / 2)),
  facile: (i) => (i < 4 ? 1 : 2),
  difficile: (i) => (i < 2 ? 4 : 5),
};

/**
 * Mazzo deterministico: con lo stesso seme e lo stesso archivio dà le stesse parole
 * nello stesso ordine (serve per le sfide asincrone e per il server).
 * Non ripete parole finché il livello non è esaurito; se un livello è vuoto usa il più vicino.
 */
export function buildDeck(pool: readonly GameQuiz[], seed: number, curve: Curve | ((i: number) => number) = 'progressiva', exclude?: ReadonlySet<string>): Deck {
  const levelOf = typeof curve === 'function' ? curve : CURVES[curve];
  const rnd = seededRandom(seed);
  const byLevel = new Map<number, GameQuiz[]>();
  const sorted = [...pool].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const q of sorted) {
    const lv = Math.min(5, Math.max(1, Math.round(q.level)));
    if (!byLevel.has(lv)) byLevel.set(lv, []);
    byLevel.get(lv)!.push(q);
  }
  for (const list of byLevel.values()) {
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(rnd() * (i + 1));
      [list[i], list[j]] = [list[j]!, list[i]!];
    }
    // Le parole escluse (già viste) vanno in fondo, così si usano solo se servono.
    if (exclude?.size) list.sort((a, b) => Number(exclude.has(a.id)) - Number(exclude.has(b.id)));
  }
  const cursor = new Map<number, number>();
  const drawn: GameQuiz[] = [];
  const pick = (target: number): GameQuiz => {
    for (let d = 0; d < 5; d++) {
      for (const lv of [target - d, target + d]) {
        const list = byLevel.get(lv);
        if (!list?.length) continue;
        const c = cursor.get(lv) ?? 0;
        cursor.set(lv, c + 1);
        return list[c % list.length]!;
      }
    }
    throw new Error('Archivio dei quiz vuoto');
  };
  return (i: number) => {
    while (drawn.length <= i) drawn.push(pick(levelOf(drawn.length)));
    return drawn[i]!;
  };
}

/** Mazzo che comincia con parole fissate (es. quelle di una sfida) e poi prosegue con `rest`. */
export function prefixDeck(prefix: readonly GameQuiz[], rest: Deck): Deck {
  return (i) => (i < prefix.length ? prefix[i]! : rest(i));
}
