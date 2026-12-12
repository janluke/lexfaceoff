import { describe, expect, it } from 'vitest';
import { buildDeck, judgeGame, Run, tooFast, type GameQuiz } from '../src';

const pool: GameQuiz[] = ['sera', 'anno', 'naso', 'mare', 'pane', 'luna', 'vela', 'remo'].flatMap((w, i) =>
  [1, 2, 3, 4, 5].map((level) => ({ id: `it-${w}-${level}${i}`, word: w, clue: `definizione di ${i}`, level })));

const newRun = () => Run.create(buildDeck(pool, 7, 'progressiva'), { id: 'u1', name: 'Anna' }, 7);

/** Starts the run and returns the time the first word appears. */
function started(run: Run): number {
  run.start(0);
  const at = run.nextAlarm(0)!;
  run.tick(at);
  return at;
}

describe('partita in differita sul server', () => {
  it('parte solo quando il giocatore è pronto, poi la prima parola', () => {
    const run = newRun();
    expect(run.state.match.phase).toBe('countdown');
    expect(run.nextAlarm(0)).toBeNull();
    started(run);
    expect(run.state.match.phase).toBe('playing');
    expect(run.state.events[0]).toMatchObject({ e: 'word', i: 0 });
  });

  it('la vista non contiene parola, ordine né id della parola in gioco', () => {
    const run = newRun();
    const at = started(run);
    const word = run.state.match.word!.quiz.word;
    const id = run.state.match.word!.quiz.id;
    const json = JSON.stringify(run.view(at + 10));
    expect(json).not.toContain(id);
    expect(json).not.toContain('"order"');
    expect(json).not.toContain(`"${word}"`);
    expect(run.view(at + 10).word!.length).toBe(word.length);
  });

  it('controlla i tentativi e registra gli eventi', () => {
    const run = newRun();
    const at = started(run);
    const w = run.state.match.word!;
    expect(run.submit('zzz', w.startedAt + 500)).toBe('wrong');
    expect(run.submit(['boh', w.quiz.word], w.startedAt + 900, true)).toBe('correct');
    const kinds = run.state.events.map((e) => e.e);
    expect(kinds).toEqual(['word', 'attempt', 'attempt', 'close']);
    expect(at).toBe(w.shownAt);
  });

  it('a fine partita: punteggio, parole con id completo, nessun abbandono', () => {
    const run = newRun();
    started(run);
    let t = run.state.match.word!.startedAt;
    for (let i = 0; i < 3; i++) {
      const w = run.state.match.word!;
      t = w.startedAt + 3000;
      run.submit(w.quiz.word, t);
      run.tick(run.nextAlarm(t)!);
    }
    run.tick(t + 120_000);
    expect(run.over).toBe(true);
    const r = run.result()!;
    expect(r.score.solved).toBe(3);
    expect(r.abandoned).toBe(false);
    expect(r.words[0]!.q).toMatch(/^it-/);
    expect(r.judged.suspicious).toBe(false);
  });

  it('uscire prima della fine è un abbandono', () => {
    const run = newRun();
    const at = started(run);
    run.quit(at + 1000);
    expect(run.over).toBe(true);
    expect(run.result()!.abandoned).toBe(true);
  });

  it('dopo la fine i tentativi sono ignorati', () => {
    const run = newRun();
    const at = started(run);
    run.quit(at + 1000);
    expect(run.submit('sera', at + 2000)).toBe('ignored');
  });
});

describe('risposte troppo veloci', () => {
  it('veloce = indovinata con la sola iniziale prima del tempo minimo del livello', () => {
    expect(tooFast({ level: 3, outcome: 'solved', sinceShownMs: 900, revealed: 1 })).toBe(true);
    expect(tooFast({ level: 3, outcome: 'solved', sinceShownMs: 900, revealed: 2 })).toBe(false);
    expect(tooFast({ level: 3, outcome: 'solved', sinceShownMs: 4000, revealed: 1 })).toBe(false);
    expect(tooFast({ level: 3, outcome: 'timeout', sinceShownMs: 900, revealed: 1 })).toBe(false);
  });

  it('una partita è sospetta solo se lo è sistematicamente', () => {
    const fast = { level: 4, outcome: 'solved' as const, sinceShownMs: 800, revealed: 1 };
    const normal = { level: 4, outcome: 'solved' as const, sinceShownMs: 6000, revealed: 3 };
    expect(judgeGame([fast, fast, fast]).suspicious).toBe(false); // troppo poche parole
    expect(judgeGame([fast, fast, fast, normal, normal, normal]).suspicious).toBe(true);
    expect(judgeGame([fast, fast, normal, normal, normal, normal]).suspicious).toBe(false);
  });
});

describe('uscire durante il conto alla rovescia', () => {
  it('nessuna parola vista: la partita torna da iniziare', () => {
    const run = newRun();
    run.start(0);
    run.cancel(1000);
    expect(run.state.match.phase).toBe('countdown');
    expect(run.nextAlarm(1000)).toBeNull();
    expect(run.state.events).toEqual([]);
  });

  it('dopo la prima parola non si annulla più', () => {
    const run = newRun();
    const at = started(run);
    run.cancel(at + 100);
    expect(run.state.match.phase).toBe('playing');
  });
});

describe('run view', () => {
  it('never carries the seed: with the archive it would give every word of the game', () => {
    const quiz = (i: number) => ({ id: `it-parola${i}-abc`, word: `parola${i}`, clue: `clue ${i}`, level: 1 });
    const run = Run.create(quiz, { id: 'u', name: 'U' }, 12345);
    run.start(0);
    run.tick(3000);
    const sent = JSON.stringify(run.view(3000));
    expect(sent).not.toContain('seed');
    expect(sent).not.toContain('12345');
    expect(sent).not.toContain('parola');
    expect(run.submit({ not: 'text' }, 3100)).toBe('wrong');
  });
});
