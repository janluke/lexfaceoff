/** Microfono aperto una sola volta per tutta la sessione (su iOS evita richieste ripetute). */
export interface MicSession {
  sampleRate: number;
  /** Chiamata per ogni blocco audio, con il livello RMS del blocco. */
  onChunk: (chunk: Float32Array, rms: number) => void;
  close: () => Promise<void>;
}

export async function openMic(): Promise<MicSession> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    video: false,
  });
  const ctx = new AudioContext();
  await ctx.resume();
  await ctx.audioWorklet.addModule(`${import.meta.env.BASE_URL}mic-worklet.js`);
  const source = ctx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(ctx, 'mic-capture');
  // Il nodo deve essere collegato a una destinazione per ricevere audio su alcuni browser;
  // un guadagno a zero evita di riprodurre il microfono.
  const mute = ctx.createGain();
  mute.gain.value = 0;
  source.connect(node).connect(mute).connect(ctx.destination);

  const session: MicSession = {
    sampleRate: ctx.sampleRate,
    onChunk: () => {},
    close: async () => {
      stream.getTracks().forEach((t) => t.stop());
      await ctx.close();
    },
  };
  node.port.onmessage = (e: MessageEvent<Float32Array>) => {
    const chunk = e.data;
    let sum = 0;
    for (let i = 0; i < chunk.length; i++) sum += chunk[i]! * chunk[i]!;
    session.onChunk(chunk, Math.sqrt(sum / chunk.length));
  };
  return session;
}
