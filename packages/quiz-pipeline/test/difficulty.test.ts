import { describe, expect, it } from 'vitest';
import { lexicalDifficulty, levelFromScore, quizDifficulty } from '../src/difficulty';

describe('difficoltà', () => {
  it('le parole comuni e corte sono facili', () => {
    expect(levelFromScore(lexicalDifficulty(5.6, 4, true))).toBe(1);
  });
  it('le parole rare e lunghe sono difficili', () => {
    expect(levelFromScore(lexicalDifficulty(1.5, 12, false))).toBe(5);
  });
  it('il Vocabolario di base abbassa la difficoltà', () => {
    expect(lexicalDifficulty(3, 7, true)).toBeLessThan(lexicalDifficulty(3, 7, false));
  });
  it('combina il giudizio di Claude', () => {
    const easy = quizDifficulty({ zipf: 4, length: 6, deMauro: false, clueRating: 1 });
    const hard = quizDifficulty({ zipf: 4, length: 6, deMauro: false, clueRating: 5 });
    expect(hard.score).toBeGreaterThan(easy.score);
    expect(easy.level).toBeGreaterThanOrEqual(1);
    expect(hard.level).toBeLessThanOrEqual(5);
  });
});
