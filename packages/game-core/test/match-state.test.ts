import { describe, expect, it } from 'vitest';
import {
  buildDeck, clockRunning, compareScores, createMatch, currentMask, nextDeadline, playerScore, readingDelayMs, readingProgress, remainingMs,
  resume, startMatch, submit, tick, redactMatch, nextRevealDeadline, type GameQuiz,
} from '../src';

const pool: GameQuiz[] = [
  { id: 'a', word: 'sera', clue: 'Dopo il tramonto', level: 1 },
  { id: 'b', word: 'anno', clue: 'Bisestile', level: 1 },
  { id: 'c', word: 'pasticcino', clue: 'Dolcetto', level: 2 },
  { id: 'd', word: 'città', clue: 'Grande centro abitato', level: 3 },
  { id: 'e', word: 'enigma', clue: 'Mistero', level: 5 },
];
const deck = buildDeck(pool, 42);

/** Match without reading time, so that the clock tests stay simple (reading has its own tests). */
const NO_READING = { readingMsPerChar: 0, readingMinMs: 0 };

function started(players = 1, now = 0) {
  const s = createMatch({ players: Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `P${i}` })), seed: 7, rules: NO_READING });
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

  it('tempo di lettura a orologio fermo, poi una lettera ogni 2 s', () => {
    const long: GameQuiz = { id: 'l', word: 'abate', clue: 'Guida una comunità di monaci benedettini', level: 2 };
    const s = tick(startMatch(createMatch({ players: [{ id: 'p', name: 'P' }], seed: 1 }), 0), () => long, 3000);
    const read = readingDelayMs(long.clue, s.rules);
    expect(read).toBe(2000); // 40 characters × 50 ms
    expect(clockRunning(s, 0, 3000 + read - 1)).toBe(false);
    expect(remainingMs(s, 0, 3000 + read - 1)).toBe(60_000);
    expect(readingProgress(s, 3000 + read / 2)).toBeCloseTo(0.5);
    expect(readingProgress(s, 3000 + read)).toBeNull();
    expect(clockRunning(s, 0, 3000 + read)).toBe(true);
    expect(remainingMs(s, 0, 3000 + read + 1000)).toBe(59_000);
    expect(currentMask(s, 3000 + read + 1999)!.filter(Boolean)).toHaveLength(1);
    expect(currentMask(s, 3000 + read + 2000)!.filter(Boolean)).toHaveLength(2);
  });

  it('risposta durante la lettura: nessun tempo speso', () => {
    const s0 = tick(startMatch(createMatch({ players: [{ id: 'p', name: 'P' }], seed: 1 }), 0), deck, 3000);
    const { state, result } = submit(s0, deck, s0.word!.quiz.word, 3500);
    expect(result).toBe('correct');
    expect(state.players[0]!.remainingMs).toBe(60_000);
  });

  it('lettura proporzionale alla definizione, con minimo e massimo', () => {
    const rules = createMatch({ players: [{ id: 'p', name: 'P' }], seed: 1 }).rules;
    expect(readingDelayMs('Bisestile', rules)).toBe(1500);
    expect(readingDelayMs('x'.repeat(200), rules)).toBe(4000);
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
    const pause = s.rules.feedbackMs;
    s = tick(s, deck, 7000 + pause);
    expect(s.phase).toBe('playing');
    expect(s.word!.deckIndex).toBe(1);
    expect(remainingMs(s, 0, 7000 + pause + 1000)).toBe(55_000);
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

  /** Duel where P0 and P1 each solve one word, after `p0ms` and `p1ms`, then P0 runs out of time. */
  function bothSolveOne(p0ms: number, p1ms: number) {
    let s = started(2);
    s = submit(s, deck, s.word!.quiz.word, 3000 + p0ms).state;
    let at = 3000 + p0ms + s.rules.feedbackMs;
    s = tick(s, deck, at);
    s = submit(s, deck, s.word!.quiz.word, at + p1ms).state;
    at += p1ms + s.rules.feedbackMs;
    s = tick(s, deck, at);
    expect(s.active).toBe(0);
    const end = nextDeadline(s)!;
    return { s: tick(s, deck, end), end };
  }

  it('duello: chi inizia finisce il tempo in parità ma l\'altro è avanti sul tempo, e ha già vinto', () => {
    const { s } = bothSolveOne(9000, 2000);
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(1);
    expect(s.end).toBe('tiebreak');
  });

  it('duello: l\'altro è indietro sul tempo, il gioco si ferma prima della sua parola in più', () => {
    const { s: held, end } = bothSolveOne(2000, 9000);
    expect(held.phase).toBe('hold');
    expect(held.overtime).toBe(true);
    expect(held.active).toBe(1);
    expect(held.last!.result.outcome).toBe('timeout');
    expect(held.word!.deckIndex).toBe(2); // the next word (and its clue) is not shown yet
    expect(remainingMs(held, 1, end + 10_000)).toBe(51_000); // clock stopped
    expect(resume(held, deck, end + 5000, 0)).toBe(held); // only who plays the extra word continues
    const s = resume(held, deck, end + 5000);
    expect(s.phase).toBe('playing');
    expect(s.word!.deckIndex).toBe(3);
    expect(s.word!.shownAt).toBe(end + 5000);
    expect(remainingMs(s, 1, end + 5000)).toBe(51_000);
    const r = submit(s, deck, s.word!.quiz.word, end + 15_000);
    expect(r.result).toBe('correct');
    expect(r.state.phase).toBe('over');
    expect(r.state.winner).toBe(1);
    expect(r.state.end).toBe('extraWord');
  });

  it('duello: se l\'altro non indovina la parola in più vince chi era avanti sul tempo', () => {
    const { s: held, end } = bothSolveOne(2000, 9000);
    let s = resume(held, deck, end + 1000);
    s = tick(s, deck, nextDeadline(s)!);
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(0);
    expect(s.end).toBe('tiebreak');
    expect(s.players[1]!.remainingMs).toBe(0);
  });

  it('duello: la sosta prima della parola in più finisce da sola dopo holdMaxMs', () => {
    const { s: held, end } = bothSolveOne(2000, 9000);
    expect(nextDeadline(held)).toBe(end + held.rules.holdMaxMs);
    const s = tick(held, deck, end + held.rules.holdMaxMs);
    expect(s.phase).toBe('playing');
    expect(s.active).toBe(1);
  });

  it('duello: stesse parole e stesso tempo all\'ultima parola, l\'altro gioca una parola in più; se non la indovina è pareggio', () => {
    const { s: held } = bothSolveOne(4000, 4000);
    expect(held.phase).toBe('hold');
    let s = resume(held, deck, nextDeadline(held)! - 1);
    s = tick(s, deck, nextDeadline(s)!);
    expect(s.winner).toBeNull();
    expect(s.end).toBe('draw');
  });

  it('duello: nessuno indovina nulla, l\'altro gioca una parola in più; se non la indovina è pareggio', () => {
    let s = started(2);
    s = tick(s, deck, nextDeadline(s)!);
    expect(s.phase).toBe('hold');
    s = tick(s, deck, nextDeadline(s)!);
    s = tick(s, deck, nextDeadline(s)!);
    expect(s.phase).toBe('over');
    expect(s.winner).toBeNull();
    expect(s.end).toBe('draw');
    expect(s.players.map((p) => p.remainingMs)).toEqual([0, 0]);
  });

  it('duello: il turno passa solo con la risposta giusta, chi finisce il tempo con una parola in meno perde', () => {
    let s = started(2);
    s = submit(s, deck, 'boh', 4000).state;
    expect(s.active).toBe(0);
    s = submit(s, deck, s.word!.quiz.word, 5000).state;
    expect(s.active).toBe(1);
    expect(remainingMs(s, 0, 9999)).toBe(58_000);
    const next = 5000 + s.rules.feedbackMs;
    s = tick(s, deck, next);
    expect(remainingMs(s, 1, 10_000)).toBe(60_000 - (10_000 - next));
    // l'altro non può rispondere fuori turno
    expect(submit(s, deck, s.word!.quiz.word, 7000, 0).result).toBe('ignored');
    s = tick(s, deck, next + 60_000);
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(0);
  });

  it('punteggio e spareggio', () => {
    let s = started();
    s = submit(s, deck, s.word!.quiz.word, 10_000).state;
    const sc = playerScore(s.players[0]!);
    expect(sc).toMatchObject({ solved: 1, tiebreakMs: 53_000 });
    expect(compareScores(sc, { solved: 1, tiebreakMs: 40_000, wrong: 0 })).toBeGreaterThan(0);
    expect(compareScores(sc, { solved: 2, tiebreakMs: 0, wrong: 0 })).toBeLessThan(0);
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

describe('vista oscurata (online)', () => {
  it('nasconde parola, ordine e id, ma tiene definizione, lunghezza e lettere rivelate', () => {
    const s = started(2); // parte col countdown già finito, parola in corso
    const now = s.word!.startedAt;
    const r = redactMatch(s, now);
    expect(r.word).not.toBeNull();
    const w = r.word!;
    // Niente parola né ordine né quiz nella vista.
    expect((w as unknown as Record<string, unknown>).quiz).toBeUndefined();
    expect((w as unknown as Record<string, unknown>).order).toBeUndefined();
    expect(JSON.stringify(r)).not.toContain(s.word!.quiz.word);
    // Tiene ciò che serve al client.
    expect(w.clue).toBe(s.word!.quiz.clue);
    expect(w.length).toBe(s.word!.quiz.word.length);
    expect(w.mask).toEqual(currentMask(s, now));
    expect(w.mask.filter(Boolean)).toHaveLength(1); // solo la prima lettera all'avvio
  });

  it('la maschera cresce col tempo e resta coerente con currentMask', () => {
    const s = started(2);
    const later = s.word!.startedAt + 2 * s.rules.revealIntervalMs + 10;
    const r = redactMatch(s, later);
    expect(r.word!.mask).toEqual(currentMask(s, later));
    expect(r.word!.mask.filter(Boolean).length).toBeGreaterThan(1);
  });

  it('le parole già chiuse restano in chiaro, la corrente no', () => {
    let s = started(2);
    const first = s.word!.quiz.word;
    s = submit(s, deck, first, s.word!.startedAt + 100).state; // indovinata: va nei results
    const r = redactMatch(s, s.phaseUntil ?? 0);
    expect(JSON.stringify(r.players)).toContain(first); // risultato passato in chiaro
  });

  it('senza parola corrente la vista ha word null', () => {
    const s = startMatch(createMatch({ players: [{ id: 'p0', name: 'P0' }], seed: 7 }), 0);
    expect(redactMatch(s, 0).word).toBeNull();
  });

  it('nextRevealDeadline segna la prossima lettera, poi null', () => {
    const s = started(2);
    const w = s.word!;
    expect(nextRevealDeadline(s, w.startedAt)).toBe(w.startedAt + s.rules.revealIntervalMs);
    // Dopo aver rivelato tutte le lettere rivelabili, non ce ne sono altre.
    const end = w.startedAt + (w.order.length + 1) * s.rules.revealIntervalMs;
    expect(nextRevealDeadline(s, end)).toBeNull();
  });
});

describe('invio: testo scritto e voce', () => {
  it('trova la risposta dentro un trascritto con più parole', () => {
    const s = started();
    const word = s.word!.quiz.word;
    const r = submit(s, deck, `ehm ${word} credo`, s.word!.startedAt + 100);
    expect(r.result).toBe('correct');
  });

  it('una voce che non contiene la risposta è ignorata, non conta come errore', () => {
    const s = started();
    const before = s.word!.wrong;
    const r = submit(s, deck, 'tutt altra cosa', s.word!.startedAt + 100, s.active, true);
    expect(r.result).toBe('ignored');
    expect(r.state.word!.wrong).toBe(before);
  });

  it('un testo scritto sbagliato conta come errore', () => {
    const s = started();
    const r = submit(s, deck, 'xyz', s.word!.startedAt + 100, s.active, false);
    expect(r.result).toBe('wrong');
    expect(r.state.word!.wrong).toBe(s.word!.wrong + 1);
  });

  it('più candidati del riconoscitore: basta che uno sia la risposta', () => {
    const s = started();
    const word = s.word!.quiz.word;
    const r = submit(s, deck, ['sbagliata', word, 'altra'], s.word!.startedAt + 100, s.active, true);
    expect(r.result).toBe('correct');
  });

  it('più candidati vocali nessuno giusto: ignorato, niente errore', () => {
    const s = started();
    const before = s.word!.wrong;
    const r = submit(s, deck, ['pippo', 'pluto', 'paperino'], s.word!.startedAt + 100, s.active, true);
    expect(r.result).toBe('ignored');
    expect(r.state.word!.wrong).toBe(before);
  });
});
