export type VoiceStatus = 'off' | 'loading' | 'ready' | 'listening' | 'error';

export interface VoiceCallbacks {
  /** Testo riconosciuto (parziale o finale) con eventuali alternative. */
  onText(texts: string[], final: boolean): void;
  onStatus(status: VoiceStatus, detail?: string): void;
}

export interface VoiceSession {
  /** Comincia ad ascoltare per una nuova parola; `hints` sono le parole plausibili. */
  listen(hints: string[]): void;
  /** Smette di ascoltare (pausa tra le parole, fine turno). */
  pause(): void;
  close(): void;
}
