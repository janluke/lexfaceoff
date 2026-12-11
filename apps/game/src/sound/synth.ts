/**
 * The game's sound effects, synthesised from scratch (no third-party samples, so no licences).
 *
 * The same code renders the sounds in the browser at run time and, through
 * `scripts/build-sounds.ts`, the WAV files that the Android app plays. It must stay plain,
 * erasable TypeScript with no imports so that Node can run it directly.
 *
 * Every sound is short, quiet and far from speech (pure tones, clicks, filtered noise), so
 * that voice recognition, which listens during the match, does not take it for a word.
 */

export type SoundId =
  /** Button pressed: light click. */
  | 'click'
  /** New notification on the bell: short two-note chime. */
  | 'notify'
  /** Opponent found in the arena: short gong. */
  | 'found'
  /** Countdown 3 and 2: low tick. */
  | 'count'
  /** Countdown 1: the same tick, higher. */
  | 'countLast'
  /** A new letter appears: soft tick. */
  | 'letter'
  /** Every second of the last 10: clock tick. */
  | 'clock'
  /** Correct answer: positive chord. */
  | 'correct'
  /** Wrong answer: short dull thud. */
  | 'wrong'
  /** Turn passes to the other player: swoosh. */
  | 'turn'
  /** End of the match: short jingle. */
  | 'end';

export const SOUND_IDS: readonly SoundId[] = [
  'click', 'notify', 'found', 'count', 'countLast', 'letter', 'clock', 'correct', 'wrong', 'turn', 'end',
];

/** Sample rate of the WAV files (the browser renders at its own rate). */
export const FILE_SAMPLE_RATE = 44_100;

/** Peak level of each sound (0..1): UI sounds stay well below the game ones. */
const PEAK: Record<SoundId, number> = {
  click: 0.22, notify: 0.4, found: 0.5, count: 0.42, countLast: 0.42, letter: 0.22, clock: 0.3,
  correct: 0.5, wrong: 0.5, turn: 0.32, end: 0.5,
};

const TAU = 2 * Math.PI;

/** Small deterministic PRNG, so that the noise (and the WAV files) are the same at every run. */
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Attack/exponential-decay envelope: 0 before `start`, rises in `attack` s, decays with time constant `decay` s. */
function env(t: number, start: number, attack: number, decay: number): number {
  const x = t - start;
  if (x < 0) return 0;
  if (x < attack) return x / attack;
  return Math.exp(-(x - attack) / decay);
}

/** Bell-like note: fundamental plus a few softer harmonics, each decaying faster than the one below. */
function note(t: number, start: number, freq: number, decay: number, partials: [number, number][] = [[1, 1], [2, 0.25], [3, 0.08]]): number {
  const x = t - start;
  if (x < 0) return 0;
  let v = 0;
  for (const [ratio, amp] of partials) v += amp * Math.sin(TAU * freq * ratio * x) * env(t, start, 0.004, decay / ratio ** 0.5);
  return v;
}

/** RBJ band-pass biquad with a centre frequency that may change at every sample. */
function bandPass(rate: number, q: number) {
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  return (x: number, freq: number) => {
    const w = (TAU * freq) / rate;
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    const y = ((alpha * x) - (alpha * x2) + (2 * Math.cos(w) * y1) - ((1 - alpha) * y2)) / a0;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    return y;
  };
}

/** One-pole low-pass. */
function lowPass(rate: number, freq: number) {
  const k = 1 - Math.exp((-TAU * freq) / rate);
  let y = 0;
  return (x: number) => (y += k * (x - y));
}

const DURATION: Record<SoundId, number> = {
  click: 0.04, notify: 0.55, found: 1.1, count: 0.12, countLast: 0.14, letter: 0.07, clock: 0.05,
  correct: 0.7, wrong: 0.22, turn: 0.3, end: 1.5,
};

type Voice = (t: number, rate: number) => number;

function voiceFor(id: SoundId, rate: number): Voice {
  const random = rng(SOUND_IDS.indexOf(id) + 1);
  switch (id) {
    case 'click': {
      const lp = lowPass(rate, 5000);
      return (t) => Math.sin(TAU * 1700 * t) * env(t, 0, 0.0008, 0.006) + 0.4 * lp(random() * 2 - 1) * env(t, 0, 0.0005, 0.003);
    }
    case 'notify':
      // E6 then A6, like a soft doorbell.
      return (t) => note(t, 0, 1318.5, 0.18) + 0.85 * note(t, 0.11, 1760, 0.22);
    case 'found': {
      // Inharmonic partials of a small gong around G3, with a soft mallet attack.
      const partials: [number, number][] = [[1, 1], [1.48, 0.5], [2.76, 0.35], [4.07, 0.15], [5.4, 0.08]];
      return (t) => partials.reduce((v, [r, a]) => v + a * Math.sin(TAU * 196 * r * t + r) * env(t, 0, 0.006, 0.45 / r ** 0.6), 0)
        * (1 + 0.04 * Math.sin(TAU * 5 * t));
    }
    case 'count':
    case 'countLast': {
      // Wood-block tick with a quick downward pitch bend; the last one an octave higher.
      const f = id === 'count' ? 660 : 1320;
      return (t) => Math.sin(TAU * f * (t - 0.6 * t * t)) * env(t, 0, 0.002, 0.03) + 0.3 * Math.sin(TAU * f * 2.01 * t) * env(t, 0, 0.002, 0.012);
    }
    case 'letter': {
      // Rounded tick: low-passed sine with a slower attack than the clock.
      const lp = lowPass(rate, 2500);
      return (t) => lp(Math.sin(TAU * 1046.5 * t)) * env(t, 0, 0.004, 0.018);
    }
    case 'clock': {
      // Sharper "tock": high partial plus a bit of noise.
      const lp = lowPass(rate, 7000);
      return (t) => Math.sin(TAU * 2093 * t) * env(t, 0, 0.0008, 0.008) + 0.5 * Math.sin(TAU * 1250 * t) * env(t, 0, 0.0008, 0.014)
        + 0.25 * lp(random() * 2 - 1) * env(t, 0, 0.0005, 0.004);
    }
    case 'correct':
      // C major arpeggio, then the octave: C5 E5 G5 C6.
      return (t) => note(t, 0, 523.25, 0.3) + note(t, 0.045, 659.25, 0.3) + note(t, 0.09, 783.99, 0.32) + 0.9 * note(t, 0.15, 1046.5, 0.35);
    case 'wrong': {
      // Low thump that drops in pitch, with a muffled noise burst.
      const lp = lowPass(rate, 400);
      return (t) => Math.sin(TAU * (120 * t - 60 * t * t * 4)) * env(t, 0, 0.003, 0.06) + 0.8 * lp(random() * 2 - 1) * env(t, 0, 0.002, 0.03);
    }
    case 'turn': {
      // Noise through a band-pass that sweeps upwards: an airy swoosh as long as the hand-over.
      const bp = bandPass(rate, 1.6);
      const len = DURATION.turn;
      return (t) => {
        const p = t / len;
        const shape = Math.sin(Math.PI * Math.min(1, p)) ** 2;
        return bp(random() * 2 - 1, 500 * (1 + 5 * p * p)) * shape;
      };
    }
    case 'end': {
      // G4 C5 E5, then a C major chord that rings out.
      const chord = 0.36;
      return (t) => note(t, 0, 392, 0.22) + note(t, 0.12, 523.25, 0.22) + note(t, 0.24, 659.25, 0.22)
        + 0.7 * (note(t, chord, 523.25, 0.55) + note(t, chord, 659.25, 0.55) + note(t, chord, 783.99, 0.55) + 0.8 * note(t, chord, 1046.5, 0.5));
    }
  }
}

/** Renders a sound as mono samples in -1..1, normalised to its peak level, with short fades at both ends. */
export function renderSound(id: SoundId, rate: number): Float32Array<ArrayBuffer> {
  const n = Math.round(DURATION[id] * rate);
  const out = new Float32Array(n);
  const voice = voiceFor(id, rate);
  let max = 0;
  for (let i = 0; i < n; i++) {
    const v = voice(i / rate, rate);
    out[i] = v;
    max = Math.max(max, Math.abs(v));
  }
  const fade = Math.min(n, Math.round(0.004 * rate));
  const gain = max > 0 ? PEAK[id] / max : 0;
  for (let i = 0; i < n; i++) {
    let g = gain;
    if (i >= n - fade) g *= (n - 1 - i) / fade;
    out[i] = (out[i] ?? 0) * g;
  }
  return out;
}

/** 16-bit PCM mono WAV file. */
export function encodeWav(samples: Float32Array, rate: number): Uint8Array {
  const bytes = new Uint8Array(44 + samples.length * 2);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string) => { for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i); };
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const v = Math.max(-1, Math.min(1, samples[i] ?? 0));
    view.setInt16(44 + i * 2, Math.round(v * 32767), true);
  }
  return bytes;
}
