import { describe, expect, it } from 'vitest';
import {
  buildDeck, compareScores, createMatch, currentMask, nextDeadline, pass, playerScore, remainingMs,
  startMatch, submit, tick, type GameQuiz,
} from '../src';

const pool: GameQuiz[] = [
  { id: 'a', word: 'sera', clue: 'Dopo il tramonto', level: 1 },
  { id: 'b', word: 'anno', clue: 'Bisestile', level: 1 },
  { id: 'c', word: 'pasticcino', clue: 'Dolcetto', level: 2 },
  { id: 'd', word: 'città', clue: 'Grande centro abitato', level: 3 },
  { id: 'e', word: 'enigma', clue: 'Mistero', level: 5 },
];
const deck = buildDeck(pool, 42);

function started(players = 1, now = 0) {
  const s = createMatch({ players: Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `P${i}` })), seed: 7 });
  return tick(startMatch(s, now), deck, now + 3000); // fine del countdown
}

describe('partita', () => {
  it('parte dopo il countdown con la prima lettera visibile', () => {
    const s = started();
    expect(s.phase).toBe('playing');
    const mask = currentMask(s, 3000)!;
    expect(mask[0]).not.toBeNull();
    expect(mask.filter(Boolean)).toHaveLength(1);
  });

  it('rivela una lettera ogni 2 s ma mai l\'ultima', () => {
    const s = started();
    const len = s.word!.quiz.word.length;
    expect(currentMask(s, 3000 + 2100)!.filter(Boolean)).toHaveLength(2);
    const late = currentMask(s, 3000 + 59_000)!;
    expect(late[len - 1]).toBeNull();
  });

  it('errore senza penalità, il tempo scorre', () => {
    let s = started();
    const r = submit(s, deck, 'sbagliato', 5000);
    expect(r.result).toBe('wrong');
    s = r.state;
    expect(remainingMs(s, 0, 5000)).toBe(58_000);
    expect(s.word!.wrong).toBe(1);
  });

  it('risposta giusta: pausa a orologio fermo, poi parola nuova', () => {
    let s = started();
    const word = s.word!.quiz.word;
    const r = submit(s, deck, word.toUpperCase(), 7000);
    expect(r.result).toBe('correct');
    s = r.state;
    expect(s.phase).toBe('feedback');
    expect(s.players[0]!.remainingMs).toBe(56_000);
    s = tick(s, deck, 7000 + 1200);
    expect(s.phase).toBe('playing');
    expect(s.word!.deckIndex).toBe(1);
    expect(remainingMs(s, 0, 9200)).toBe(55_000);
  });

  it('passo: parola nuova, il turno resta', () => {
    let s = started(2);
    s = pass(s, deck, 4000);
    expect(s.active).toBe(0);
    expect(s.last!.result.outcome).toBe('passed');
  });

  it('single player: finisce allo scadere del tempo', () => {
    let s = started();
    expect(nextDeadline(s)).toBe(63_000);
    s = tick(s, deck, 70_000);
    expect(s.phase).toBe('over');
    expect(s.winner).toBeNull();
    expect(s.players[0]!.remainingMs).toBe(0);
    expect(s.last!.result.outcome).toBe('timeout');
  });

  it('duello: il turno passa solo con la risposta giusta, chi finisce il tempo perde', () => {
    let s = started(2);
    s = submit(s, deck, 'boh', 4000).state;
    expect(s.active).toBe(0);
    s = submit(s, deck, s.word!.quiz.word, 5000).state;
    expect(s.active).toBe(1);
    expect(remainingMs(s, 0, 9999)).toBe(58_000);
    s = tick(s, deck, 6200);
    expect(remainingMs(s, 1, 10_000)).toBe(60_000 - 3800);
    // l'altro non può rispondere fuori turno
    expect(submit(s, deck, s.word!.quiz.word, 7000, 0).result).toBe('ignored');
    s = tick(s, deck, 6200 + 60_000);
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(0);
  });

  it('punteggio e spareggio', () => {
    let s = started();
    s = submit(s, deck, s.word!.quiz.word, 10_000).state;
    const sc = playerScore(s.players[0]!);
    expect(sc).toMatchObject({ solved: 1, tiebreakMs: 53_000 });
    expect(compareScores(sc, { solved: 1, tiebreakMs: 40_000, passed: 0, wrong: 0 })).toBeGreaterThan(0);
    expect(compareScores(sc, { solved: 2, tiebreakMs: 0, passed: 0, wrong: 0 })).toBeLessThan(0);
  });

  it('stesso seme = stessa partita', () => {
    const a = started(), b = started();
    expect(a.word).toEqual(b.word);
  });
});

describe('mazzo', () => {
  it('segue la curva di difficoltà ed è deterministico', () => {
    const d1 = buildDeck(pool, 1), d2 = buildDeck(pool, 1);
    expect([0, 1, 2, 3].map((i) => d1(i).id)).toEqual([0, 1, 2, 3].map((i) => d2(i).id));
    expect(d1(0).level).toBe(1);
    expect(d1(2).level).toBe(2);
    expect(d1(9).level).toBe(5);
  });
  it('mette in fondo le parole già viste', () => {
    const d = buildDeck(pool, 1, () => 1, new Set(['a']));
    expect(d(0).id).toBe('b');
  });
});
