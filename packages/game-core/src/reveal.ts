/**
 * Rivelazione progressiva delle lettere.
 * La prima lettera è visibile da subito, l'ultima non viene mai rivelata.
 */
export interface RevealPlan {
  /** Posizioni (indici) nell'ordine in cui verranno rivelate, esclusa la prima. */
  order: number[];
}

/** Generatore pseudo-casuale deterministico (mulberry32), utile per i test e per il server. */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function planReveal(wordLength: number, random: () => number = Math.random): RevealPlan {
  const order: number[] = [];
  for (let i = 1; i < wordLength - 1; i++) order.push(i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  return { order };
}

/**
 * Positions visible after `elapsedMs`: the second letter appears at `firstDelayMs`
 * (defaults to `intervalMs`), then a new one every `intervalMs`.
 */
export function visiblePositions(plan: RevealPlan, elapsedMs: number, intervalMs: number, firstDelayMs = intervalMs): Set<number> {
  const steps = elapsedMs < firstDelayMs ? 0 : 1 + Math.floor((elapsedMs - firstDelayMs) / intervalMs);
  const count = Math.min(plan.order.length, steps);
  return new Set([0, ...plan.order.slice(0, count)]);
}

/** Maschera della parola, es. "p _ s _ _ _ _ i _ _". */
export function maskWord(word: string, visible: Set<number>): (string | null)[] {
  return [...word].map((ch, i) => (visible.has(i) ? ch : null));
}
