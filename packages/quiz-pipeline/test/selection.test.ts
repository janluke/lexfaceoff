import { describe, expect, it } from 'vitest';
import { answerFor } from '../src/names';
import { selectSecondClues, selectWords } from '../src/pipeline';
import type { LexiconEntry, Quiz } from '../src/types';

const entry = (word: string, zipf = 3): LexiconEntry => ({
  word,
  norm: word,
  pos: ['noun'],
  glosses: [],
  zipf,
  deMauro: false,
  flags: [],
  sources: ['wiktionary'],
});

const quiz = (norm: string, clue: string, extra: Partial<Quiz> = {}): Quiz => ({ norm, clue, ...extra }) as Quiz;

describe('selectWords with spread', () => {
  it('assigns the target levels in turn and skips excluded words', () => {
    const lex = ['alfa', 'beta', 'gamma', 'delta', 'omega'].map((w) => entry(w, 1));
    const tasks = selectWords(lex, 10, 1, new Set(['omega']), [2, 3], true);
    expect(tasks).toHaveLength(4);
    expect(tasks.map((t) => t.entry.word)).not.toContain('omega');
    expect(tasks.filter((t) => t.target === 2)).toHaveLength(2);
  });
});

describe('selectSecondClues', () => {
  it('picks words with exactly one clean quiz, commoner first, and passes the existing clue', () => {
    const lex = [entry('cane', 5), entry('gatto', 4), entry('topo', 3), entry('rana', 2)];
    const saved = [
      quiz('cane', 'Il migliore amico'),
      quiz('cane', 'Abbaia'), // already has two clues
      quiz('gatto', 'Fa le fusa'),
      quiz('topo', 'Lo insegue il gatto', { factcheck: { verdict: 'dubbio', category: 'x', reason: 'x' } }),
      quiz('rana', 'Gracida nello stagno'),
    ];
    const tasks = selectSecondClues(lex, saved, 1, 1, new Set(), [1]);
    expect(tasks).toEqual([{ entry: lex[1], target: 1, existing: ['Fa le fusa'] }]);
  });
});

describe('answerFor', () => {
  it('uses the family name for people', () => {
    expect(answerFor('Giuseppe Garibaldi', 'Garibaldi', true)).toBe('Garibaldi');
    expect(answerFor('Michelangelo', undefined, true)).toBe('Michelangelo');
  });
  it('rejects multi-word and too short names', () => {
    expect(answerFor('Nuova Zelanda', undefined, false)).toBeUndefined();
    expect(answerFor('Po', undefined, false)).toBeUndefined();
    expect(answerFor('Jean-Paul Sartre', undefined, true)).toBeUndefined();
  });
});
