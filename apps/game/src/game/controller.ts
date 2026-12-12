import type { MatchState, SubmitResult } from '@lexfaceoff/game-core';

/**
 * Ciò che la schermata di gioco sa fare con una partita, che sia locale
 * (single player, stesso dispositivo) o online (stato tenuto dal server).
 */
export interface MatchController {
  state: MatchState;
  /** Ora corrente sull'orologio della partita (per l'online: allineata al server). */
  now(): number;
  /** Indici dei giocatori che usano questo dispositivo. */
  local: number[];
  submit(text: string): SubmitResult;
  quit(): void;
  /** Duel stopped before the extra word: the player who gets it continues. */
  resume(): void;
}
