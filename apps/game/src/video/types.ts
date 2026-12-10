export type CallState = 'idle' | 'starting' | 'connecting' | 'connected' | 'failed';

export interface CallCallbacks {
  onLocal(stream: unknown): void;
  onRemote(stream: unknown | null): void;
  onState(s: CallState, detail?: string): void;
  /** Manda un messaggio di segnalazione all'altro giocatore (via stanza). */
  signal(data: unknown): void;
}

export interface VideoCall {
  /** Messaggio di segnalazione arrivato dall'altro giocatore. */
  handle(data: unknown): void;
  setMic(on: boolean): void;
  setCamera(on: boolean): void;
  stop(): void;
}
