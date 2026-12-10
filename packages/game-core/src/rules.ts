/** Parametri di gioco, modificabili per tarare il ritmo. */
export interface GameRules {
  /** Tempo a disposizione di ogni giocatore, in ms. */
  playerTimeMs: number;
  /** Intervallo tra una lettera rivelata e la successiva, in ms. */
  revealIntervalMs: number;
}

export const DEFAULT_RULES: GameRules = {
  playerTimeMs: 60_000,
  revealIntervalMs: 2_000,
};
