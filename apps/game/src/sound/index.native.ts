// Sound effects on Android: the WAV files rendered by scripts/build-sounds.mjs, played with expo-audio.
import { createAudioPlayer, setAudioModeAsync, type AudioPlayer } from 'expo-audio';
import type { SoundId } from './synth';

export type { SoundId } from './synth';

const SOURCES: Record<SoundId, number> = {
  click: require('../../assets/sounds/click.wav'),
  notify: require('../../assets/sounds/notify.wav'),
  found: require('../../assets/sounds/found.wav'),
  count: require('../../assets/sounds/count.wav'),
  countLast: require('../../assets/sounds/countLast.wav'),
  letter: require('../../assets/sounds/letter.wav'),
  clock: require('../../assets/sounds/clock.wav'),
  correct: require('../../assets/sounds/correct.wav'),
  wrong: require('../../assets/sounds/wrong.wav'),
  turn: require('../../assets/sounds/turn.wav'),
  end: require('../../assets/sounds/end.wav'),
};

let enabled = true;
let modeSet = false;
const players = new Map<SoundId, AudioPlayer>();

/** Turns all sound effects on or off (the "Suoni" switch in the settings). */
export function setSoundEnabled(on: boolean) {
  enabled = on;
}

/** Plays a sound effect, if sounds are on. Never throws: a sound that cannot play is skipped. */
export function playSound(id: SoundId) {
  if (!enabled) return;
  try {
    if (!modeSet) {
      modeSet = true;
      // Game effects: silent when the phone is on silent, and never pause the user's music.
      void setAudioModeAsync({ playsInSilentMode: false, interruptionMode: 'mixWithOthers' }).catch(() => {});
    }
    let p = players.get(id);
    if (!p) {
      p = createAudioPlayer(SOURCES[id]);
      players.set(id, p);
    }
    void p.seekTo(0).catch(() => {});
    p.play();
  } catch {
    // The game goes on silently.
  }
}
