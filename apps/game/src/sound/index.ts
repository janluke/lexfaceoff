// Sound effects in the browser: rendered once by the synthesiser and played through Web Audio,
// which starts them with no delay and lets several overlap (ticks, chord, swoosh).
import { renderSound, type SoundId } from './synth';

export type { SoundId } from './synth';

let enabled = true;
let ctx: AudioContext | null = null;
const buffers = new Map<SoundId, AudioBuffer>();

/** Turns all sound effects on or off (the "Suoni" switch in the settings). */
export function setSoundEnabled(on: boolean) {
  enabled = on;
}

function context(): AudioContext | null {
  if (ctx) return ctx;
  if (typeof window === 'undefined' || typeof AudioContext === 'undefined') return null;
  ctx = new AudioContext({ latencyHint: 'interactive' });
  return ctx;
}

/**
 * Plays a sound effect, if sounds are on. Never throws: a sound that cannot play is skipped.
 * Browsers only start audio after the first tap or key press, which always precedes a match.
 */
export function playSound(id: SoundId) {
  if (!enabled) return;
  try {
    const c = context();
    if (!c) return;
    if (c.state === 'suspended') void c.resume().catch(() => {});
    let buf = buffers.get(id);
    if (!buf) {
      const data = renderSound(id, c.sampleRate);
      buf = c.createBuffer(1, data.length, c.sampleRate);
      buf.copyToChannel(data, 0);
      buffers.set(id, buf);
    }
    const src = c.createBufferSource();
    src.buffer = buf;
    src.connect(c.destination);
    src.start();
  } catch {
    // No audio device or audio blocked: the game goes on silently.
  }
}
