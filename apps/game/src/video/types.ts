export type CallState = 'idle' | 'connecting' | 'connected' | 'failed';

export interface CallCallbacks {
  /** The other player's stream (their audio and/or video), or null when there is none. */
  onRemote(stream: MediaStream | null): void;
  onState(s: CallState, detail?: string): void;
  /** Sends a signalling message to the other player (through the room). */
  signal(data: unknown): void;
}

export interface VideoCall {
  /** Signalling message from the other player. */
  handle(data: unknown): void;
  stop(): void;
}
