import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildDeck, createMatch, startMatch, submit, tick, type GameQuiz, type MatchState } from '@lexfaceoff/game-core';
import { encodeWav, FILE_SAMPLE_RATE, renderSound, SOUND_IDS } from '../src/sound/synth';
import { matchSnapshot, matchSoundEvents } from '../src/sound/matchSounds';

describe('synthesised sounds', () => {
  it.each(SOUND_IDS)('%s is short, finite and not loud', (id) => {
    const s = renderSound(id, 48_000);
    expect(s.length).toBeGreaterThan(0);
    expect(s.length / 48_000).toBeLessThanOrEqual(1.5);
    const peak = s.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(Number.isFinite(peak)).toBe(true);
    expect(peak).toBeGreaterThan(0.1);
    expect(peak).toBeLessThanOrEqual(0.5 + 1e-6);
    // Fades out to silence (no click at the end).
    expect(Math.abs(s[s.length - 1]!)).toBeLessThan(1e-3);
  });

  it.each(SOUND_IDS)('assets/sounds/%s.wav matches synth.ts (run "pnpm --filter game sounds")', (id) => {
    const file = readFileSync(join(__dirname, '..', 'assets', 'sounds', `${id}.wav`));
    const fresh = encodeWav(renderSound(id, FILE_SAMPLE_RATE), FILE_SAMPLE_RATE);
    expect(file.length).toBe(fresh.length);
    const a = new DataView(file.buffer, file.byteOffset, file.length);
    const b = new DataView(fresh.buffer);
    let diff = 0;
    for (let i = 44; i < fresh.length; i += 2) diff = Math.max(diff, Math.abs(a.getInt16(i, true) - b.getInt16(i, true)));
    expect(diff).toBeLessThanOrEqual(1);
  });
});

const pool: GameQuiz[] = [
  { id: 'a', word: 'sera', clue: 'Dopo il tramonto', level: 1 },
  { id: 'b', word: 'anno', clue: 'Bisestile', level: 1 },
  { id: 'c', word: 'pasticcino', clue: 'Dolcetto', level: 2 },
];
const deck = buildDeck(pool, 42);

/** Sounds heard while the match runs from `from` to `to` ms, sampled every 100 ms like the screen. */
function heard(s: MatchState, from: number, to: number, step = 100) {
  let prev = matchSnapshot(s, from);
  const out: { at: number; id: string }[] = [];
  for (let t = from + step; t <= to; t += step) {
    s = tick(s, deck, t);
    const cur = matchSnapshot(s, t);
    for (const id of matchSoundEvents(prev, cur)) out.push({ at: t, id });
    prev = cur;
  }
  return { s, out };
}

describe('match sounds', () => {
  const fresh = () => startMatch(createMatch({ players: [{ id: 'p0', name: 'P0' }], seed: 7 }), 0);

  it('countdown: three ticks, the last one higher', () => {
    let s = fresh();
    const prev = { ...matchSnapshot(s, 0), countdown: null };
    const first = matchSoundEvents(prev, matchSnapshot(s, 0));
    const { out } = heard(s, 0, 2900);
    expect([...first, ...out.map((e) => e.id)]).toEqual(['count', 'count', 'countLast']);
    s = tick(s, deck, 3000);
    expect(s.phase).toBe('playing');
  });

  it('a soft tick for each new letter, none when the word appears', () => {
    const s = tick(fresh(), deck, 3000);
    const len = s.word!.quiz.word.length;
    // The clock and the reveal start after the reading time of the clue.
    const start = s.word!.startedAt;
    const { out } = heard(s, 3000, start + 2000 * len);
    // The first letter is there from the start and the last one is never revealed.
    expect(out.filter((e) => e.id === 'letter').map((e) => e.at)).toEqual(Array.from({ length: len - 2 }, (_, i) => start + 2000 * (i + 1)));
  });

  it('a chord for a solved word', () => {
    const s0 = tick(fresh(), deck, 3000);
    const { state } = submit(s0, deck, s0.word!.quiz.word, 4000);
    expect(matchSoundEvents(matchSnapshot(s0, 3900), matchSnapshot(state, 4000))).toContain('correct');
  });

  it('clock ticks every second of the last ten, then the end jingle', () => {
    const s = tick(fresh(), deck, 3000);
    const start = s.word!.startedAt;
    const { out } = heard(s, 3000, start + 61_000);
    const clock = out.filter((e) => e.id === 'clock');
    expect(clock).toHaveLength(10);
    expect(clock[0]!.at).toBe(start + 50_000);
    expect(out.filter((e) => e.id === 'end')).toHaveLength(1);
  });
});
