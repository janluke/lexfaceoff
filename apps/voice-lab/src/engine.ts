/**
 * Interfaccia comune ai motori di riconoscimento, così il laboratorio
 * può confrontarne più di uno (Vosk ora, Whisper/Moonshine in seguito).
 */
export interface Hypothesis {
  text: string;
  final: boolean;
}

export interface RecognitionRound {
  feed(chunk: Float32Array, sampleRate: number): void;
  onHypothesis(cb: (h: Hypothesis) => void): void;
  stop(): void;
}

export interface VoiceEngine {
  name: string;
  /** `vocabulary` = parole ammesse; undefined = trascrizione libera. */
  startRound(sampleRate: number, vocabulary?: string[]): RecognitionRound;
}
