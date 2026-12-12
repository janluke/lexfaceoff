/** Parametri di gioco, modificabili per tarare il ritmo. */
export interface GameRules {
  /** Tempo a disposizione di ogni giocatore, in ms. */
  playerTimeMs: number;
  /** Intervallo tra una lettera rivelata e la successiva, in ms. */
  revealIntervalMs: number;
  /**
   * Reading time at the start of each word, with the clock stopped: `readingMsPerChar`
   * per character of the clue, clamped to [`readingMinMs`, `readingMaxMs`]. The letter
   * reveal (one every `revealIntervalMs`) starts after it.
   */
  readingMsPerChar: number;
  readingMinMs: number;
  readingMaxMs: number;
}

export const DEFAULT_RULES: GameRules = {
  playerTimeMs: 60_000,
  revealIntervalMs: 2_000,
  readingMsPerChar: 50,
  readingMinMs: 1_500,
  readingMaxMs: 4_000,
};

/** Reading time for a clue, in ms, before the clock starts. */
export function readingDelayMs(clue: string, rules: Pick<GameRules, 'readingMsPerChar' | 'readingMinMs' | 'readingMaxMs'>): number {
  const chars = [...clue.trim()].length;
  return Math.min(rules.readingMaxMs, Math.max(rules.readingMinMs, Math.round(chars * rules.readingMsPerChar)));
}
