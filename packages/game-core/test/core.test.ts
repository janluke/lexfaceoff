import { describe, expect, it } from 'vitest';
import {
  findAnswerInTranscript, findCandidates, isCorrect, maskWord, nearWordsFor, normalizeWord,
  DEFAULT_RULES, planReveal, readingDelayMs, seededRandom, visiblePositions,
} from '../src';

describe('normalizeWord', () => {
  it('toglie accenti, maiuscole e simboli', () => {
    expect(normalizeWord('Città')).toBe('citta');
    expect(normalizeWord("dell'Arena")).toBe('dellarena');
  });
});

describe('reveal', () => {
  it('non rivela mai la prima (già visibile) né l\'ultima', () => {
    const plan = planReveal(6, seededRandom(1));
    expect(plan.order.sort()).toEqual([1, 2, 3, 4]);
  });
  it('rivela una lettera ogni intervallo', () => {
    const plan = planReveal(6, seededRandom(1));
    expect(visiblePositions(plan, 0, 2000).size).toBe(1);
    expect(visiblePositions(plan, 4100, 2000).size).toBe(3);
    expect(visiblePositions(plan, 999_999, 2000).has(5)).toBe(false);
  });
  it('la seconda lettera aspetta il ritardo iniziale, poi una ogni intervallo', () => {
    const plan = planReveal(8, seededRandom(1));
    expect(visiblePositions(plan, 2900, 2000, 3000).size).toBe(1);
    expect(visiblePositions(plan, 3000, 2000, 3000).size).toBe(2);
    expect(visiblePositions(plan, 4900, 2000, 3000).size).toBe(2);
    expect(visiblePositions(plan, 5000, 2000, 3000).size).toBe(3);
  });
  it('tempo di lettura proporzionale alla definizione, con minimo e massimo', () => {
    expect(readingDelayMs('Bisestile', DEFAULT_RULES)).toBe(1500);
    expect(readingDelayMs('Guida una comunità di monaci benedettini', DEFAULT_RULES)).toBe(40 * 50);
    expect(readingDelayMs('x'.repeat(200), DEFAULT_RULES)).toBe(4000);
  });
  it('maschera la parola', () => {
    expect(maskWord('naso', new Set([0]))).toEqual(['n', null, null, null]);
  });
});

describe('candidates', () => {
  const lex = [
    { word: 'naso', freq: 10 }, { word: 'nave', freq: 20 }, { word: 'nodo', freq: 5 },
    { word: 'città', freq: 30 }, { word: 'nasi', freq: 1 },
  ];
  it('filtra per lunghezza e lettere visibili, ordinando per frequenza', () => {
    expect(findCandidates(lex, 4, ['n', null, null, null]).map((e) => e.word)).toEqual(['nave', 'naso', 'nodo', 'nasi']);
    expect(findCandidates(lex, 4, ['n', 'a', 's', null]).map((e) => e.word)).toEqual(['naso', 'nasi']);
  });
  it('confronta senza accenti', () => {
    expect(findCandidates(lex, 5, ['c', null, null, null, 'a']).map((e) => e.word)).toEqual(['città']);
  });
});

describe('nearWordsFor', () => {
  it('decodifica i distrattori', () => {
    const near = { carrozzeria: '10e 7iere 7a' };
    expect(nearWordsFor(near, 'Carrozzeria')).toEqual(['carrozzerie', 'carrozziere', 'carrozza']);
    expect(nearWordsFor(near, 'naso')).toEqual([]);
  });
});

describe('match', () => {
  it('accetta la parola esatta e le varianti', () => {
    expect(isCorrect('Naso', 'naso')).toBe(true);
    expect(isCorrect('chiave', 'chiavi', { accepted: ['chiave'] })).toBe(true);
    expect(isCorrect('nave', 'naso')).toBe(false);
  });
  it('rifiuta le varianti vicine (desinenze, genere, numero)', () => {
    expect(isCorrect('carrozziere', 'carrozzeria')).toBe(false);
    expect(isCorrect('carrozzerie', 'carrozzeria')).toBe(false);
    expect(isCorrect('pasticcini', 'pasticcino')).toBe(false);
    expect(isCorrect('nasi', 'naso')).toBe(false);
    expect(isCorrect('CITTA', 'città')).toBe(true);
  });
  it('trova la risposta in una trascrizione', () => {
    expect(findAnswerInTranscript('ehm il naso', 'naso')).toBe('naso');
    expect(findAnswerInTranscript('nave', 'naso')).toBeNull();
    expect(findAnswerInTranscript('porta voce', 'portavoce')).toBe('portavoce');
    expect(findAnswerInTranscript('n a s o', 'naso')).toBe('naso');
    expect(findAnswerInTranscript('naso lungo', 'nasolungo')).toBe('nasolungo');
    expect(findAnswerInTranscript('la gioconda', 'gioconda')).toBe('gioconda');
    expect(findAnswerInTranscript("l'aquila", 'aquila')).toBe('aquila');
    expect(findAnswerInTranscript('dell’arte', 'arte')).toBe('arte');
    expect(findAnswerInTranscript("l'aquilone", 'aquila')).toBeNull();
  });
});
