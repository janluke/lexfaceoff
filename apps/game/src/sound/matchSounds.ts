import { useEffect, useRef } from 'react';
import { remainingMs, wordView, type MatchState, type RedactedMatch } from '@lexfaceoff/game-core';

type ViewMatch = MatchState | RedactedMatch;
import { playSound } from '.';
import type { SoundId } from './synth';

/** The last seconds of a player's clock that tick, one tick per second. */
export const CLOCK_TICK_FROM_S = 10;

/** What the match sounds depend on, sampled at one instant. */
export interface MatchSnapshot {
  phase: MatchState['phase'];
  /** Number shown by the 3-2-1 countdown, or null outside it. */
  countdown: number | null;
  /** Word on the board (deck index), -1 before the first. */
  deck: number;
  /** Letters visible while the word is being played. */
  visible: number;
  /** Whole seconds left to the player on turn while playing, or null. */
  seconds: number | null;
  /** Identity of the last closed word, so that each result sounds once. */
  last: string | null;
  lastSolved: boolean;
}

export function matchSnapshot(s: ViewMatch, now: number): MatchSnapshot {
  const playing = s.phase === 'playing' && !!s.word;
  return {
    phase: s.phase,
    countdown: s.phase === 'countdown' && s.phaseUntil !== null ? Math.max(0, Math.ceil((s.phaseUntil - now) / 1000)) : null,
    deck: s.word?.deckIndex ?? -1,
    visible: playing ? (wordView(s, now)?.mask ?? []).filter((c) => c !== null).length : 0,
    seconds: playing ? Math.ceil(remainingMs(s, s.active, now) / 1000) : null,
    last: s.last ? `${s.last.result.quizId}:${s.last.player}:${s.last.result.outcome}` : null,
    lastSolved: s.last?.result.outcome === 'solved',
  };
}

/**
 * Sounds for the change from one snapshot to the next (the table "Animazioni e suoni"):
 * countdown ticks (the last one higher), a soft tick for each new letter, a clock tick every
 * second of the last ten, a chord for a solved word and a jingle at the end.
 * Wrong answers and the change of turn sound where they happen (input, split screen).
 */
export function matchSoundEvents(prev: MatchSnapshot, cur: MatchSnapshot): SoundId[] {
  const out: SoundId[] = [];
  if (cur.countdown !== null && cur.countdown > 0 && cur.countdown !== prev.countdown) {
    out.push(cur.countdown === 1 ? 'countLast' : 'count');
  }
  if (cur.last !== prev.last && cur.last !== null && cur.lastSolved) out.push('correct');
  if (cur.phase === 'playing' && prev.phase === 'playing' && cur.deck === prev.deck && cur.visible > prev.visible) out.push('letter');
  if (cur.seconds !== null && cur.seconds >= 1 && cur.seconds <= CLOCK_TICK_FROM_S && cur.seconds !== prev.seconds) out.push('clock');
  if (cur.phase === 'over' && prev.phase !== 'over') out.push('end');
  return out;
}

/** Plays the match sounds as the state moves on. Call on every frame of the match screen. */
export function useMatchSounds(s: ViewMatch, now: number) {
  const cur = matchSnapshot(s, now);
  // First frame: only the countdown may sound (a match joined later must not replay its last result).
  const prev = useRef<MatchSnapshot>({ ...cur, countdown: null });
  useEffect(() => {
    for (const id of matchSoundEvents(prev.current, cur)) playSound(id);
    prev.current = cur;
  });
}
