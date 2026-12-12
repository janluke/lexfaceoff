import type { MatchState, RedactedMatch, SubmitResult } from '@lexfaceoff/game-core';

/** Stato di partita visto dalla schermata: completo (offline) o oscurato (online). */
export type ViewMatch = MatchState | RedactedMatch;

/**
 * Esito di un tentativo dal punto di vista della schermata. Offline è immediato; online è `pending`
 * perché decide il server e la risposta arriva con lo stato aggiornato (parola risolta o `wrong` che cresce).
 */
export type SubmitFeedback = SubmitResult | 'pending';

/**
 * Ciò che la schermata di gioco sa fare con una partita, che sia locale
 * (single player, stesso dispositivo) o online (stato tenuto dal server, oscurato).
 */
export interface MatchController {
  state: ViewMatch;
  /** Ora corrente sull'orologio della partita (per l'online: allineata al server). */
  now(): number;
  /** Indici dei giocatori che usano questo dispositivo. */
  local: number[];
  /** True quando lo stato è oscurato (online): il client non ha la parola e il feedback arriva dal server. */
  online: boolean;
  /** Una stringa (digitata) o più candidati (riconoscitore vocale), verificati insieme dal server. */
  submit(text: string | string[], voice?: boolean): SubmitFeedback;
  quit(): void;
  /** Riprende dopo la pausa prima della parola in più (duello sincrono). */
  resume(): void;
}
