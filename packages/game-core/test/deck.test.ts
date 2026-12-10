import { describe, expect, it } from 'vitest';
import { buildDeck, prefixDeck, type GameQuiz } from '../src';

const q = (id: string, level: number): GameQuiz => ({ id, word: id, clue: id, level });

describe('prefixDeck', () => {
  it('usa prima le parole fissate e poi il resto', () => {
    const rest = buildDeck([q('aaaa', 1), q('bbbb', 1)], 3, () => 1);
    const d = prefixDeck([q('zzzz', 5)], rest);
    expect(d(0).id).toBe('zzzz');
    expect(['aaaa', 'bbbb']).toContain(d(1).id);
  });
});
