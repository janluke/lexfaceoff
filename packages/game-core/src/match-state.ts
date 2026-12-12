/**
 * Stato di una partita, come oggetto JSON puro e funzioni senza effetti collaterali.
 * Lo stesso codice gira nell'app (single player, duello sullo stesso dispositivo)
 * e sul server (duello online), così le regole restano una sola.
 *
 * Modello: ogni giocatore ha un orologio (60 s). Il turno ha una parola: compare con la
 * prima lettera visibile e c'è un tempo di lettura della definizione (`readingDelayMs`)
 * a orologio fermo, come in TV quando il presentatore la legge. Poi l'orologio riparte e
 * si rivela una lettera ogni `revealIntervalMs`, l'ultima mai.
 * Risposta giusta: l'orologio si ferma, breve pausa che mostra la parola, poi il turno
 * passa all'avversario (in single player resta allo stesso giocatore) con una parola nuova.
 * Risposta sbagliata: nessuna penalità, il tempo continua a scorrere.
 * Chi esaurisce il tempo ha finito: in single player la partita termina.
 * In duello il turno passa solo su risposta giusta, quindi chi ha iniziato esaurisce il tempo
 * sempre in parità di parole: per non svantaggiarlo l'altro gioca ancora col suo tempo
 * (`overtime`). Se indovina un'altra parola vince lui, altrimenti vince chi aveva più tempo
 * rimasto all'ultima parola indovinata; se nessuno ha indovinato nulla è pareggio.
 * Chi esaurisce il tempo avendo una parola in meno dell'avversario perde.
 */
import { DEFAULT_RULES, readingDelayMs, type GameRules } from './rules';
import { isCorrect } from './match';
import { maskWord, planReveal, seededRandom, visiblePositions } from './reveal';

export interface GameQuiz {
  id: string;
  word: string;
  clue: string;
  /** Livello di difficoltà 1–5. */
  level: number;
  /** Altre risposte accettate (es. varianti grafiche). */
  accepted?: string[];
}

/** Restituisce il quiz in posizione `i` del mazzo della partita. */
export type Deck = (i: number) => GameQuiz;

export type WordOutcome = 'solved' | 'timeout';

export interface WordResult {
  quizId: string;
  word: string;
  outcome: WordOutcome;
  /** Tempo speso sulla parola, in ms. */
  ms: number;
  /** Lettere visibili al momento della risposta. */
  revealed: number;
  /** Risposte sbagliate date su questa parola. */
  wrong: number;
}

export interface PlayerState {
  id: string;
  name: string;
  remainingMs: number;
  results: WordResult[];
  /** Tempo residuo al momento dell'ultima parola indovinata (spareggio). */
  lastSolveRemainingMs: number | null;
}

export type Phase = 'countdown' | 'playing' | 'feedback' | 'over';

export interface CurrentWord {
  /** Posizione nel mazzo. */
  deckIndex: number;
  quiz: GameQuiz;
  /** Ordine di rivelazione delle lettere (esclusa la prima). */
  order: number[];
  /** Instant (ms) the word appeared, with its clue. */
  shownAt: number;
  /** Instant (ms) the reading time ends: the clock and the letter reveal start here. */
  startedAt: number;
  wrong: number;
}

export interface MatchState {
  rules: MatchRules;
  seed: number;
  players: PlayerState[];
  /** Indice del giocatore di turno. */
  active: number;
  phase: Phase;
  /** Fine della fase corrente se a tempo (countdown, feedback). */
  phaseUntil: number | null;
  /** Prossima posizione libera nel mazzo. */
  nextDeckIndex: number;
  word: CurrentWord | null;
  /** Ultimo esito, per mostrare la parola durante la pausa. */
  last: { player: number; result: WordResult } | null;
  /** In duello: indice del vincitore, null se pareggio. In single player resta null. */
  winner: number | null;
  /**
   * Duel: whoever started ran out of time on equal words, so the other player gets one more
   * word: solving it wins, otherwise the tiebreak decides. Optional for older snapshots.
   */
  overtime?: boolean;
}

export interface MatchRules extends GameRules {
  /** Pausa dopo una parola indovinata (orologi fermi), in ms. */
  feedbackMs: number;
  /** Conto alla rovescia iniziale, in ms. */
  countdownMs: number;
}

export const DEFAULT_MATCH_RULES: MatchRules = {
  ...DEFAULT_RULES,
  feedbackMs: 600,
  countdownMs: 3000,
};

export function createMatch(opts: {
  players: { id: string; name: string }[];
  seed: number;
  rules?: Partial<MatchRules>;
  /** Chi comincia (default 0). */
  first?: number;
}): MatchState {
  if (opts.players.length < 1 || opts.players.length > 2) throw new Error('Da 1 a 2 giocatori');
  const rules = { ...DEFAULT_MATCH_RULES, ...opts.rules };
  return {
    rules,
    seed: opts.seed >>> 0,
    players: opts.players.map((p) => ({ ...p, remainingMs: rules.playerTimeMs, results: [], lastSolveRemainingMs: null })),
    active: opts.first ?? 0,
    phase: 'countdown',
    phaseUntil: null,
    nextDeckIndex: 0,
    word: null,
    last: null,
    winner: null,
    overtime: false,
  };
}

/** Avvia il conto alla rovescia. */
export function startMatch(s: MatchState, now: number): MatchState {
  if (s.phase !== 'countdown' || s.phaseUntil !== null) return s;
  return { ...s, phaseUntil: now + s.rules.countdownMs };
}

/** Tempo residuo del giocatore `i` all'istante `now`. */
export function remainingMs(s: MatchState, i: number, now: number): number {
  const p = s.players[i]!;
  if (s.phase !== 'playing' || i !== s.active || !s.word) return p.remainingMs;
  return Math.max(0, p.remainingMs - Math.max(0, now - s.word.startedAt));
}

/** Whether the clock of player `i` is counting down at `now` (not during the reading time). */
export function clockRunning(s: MatchState, i: number, now: number): boolean {
  return s.phase === 'playing' && i === s.active && !!s.word && now >= s.word.startedAt;
}

/** Progress (0–1) of the reading time of the current word, or null when it is not running. */
export function readingProgress(s: MatchState, now: number): number | null {
  const w = s.word;
  if (s.phase !== 'playing' || !w || now >= w.startedAt) return null;
  const total = w.startedAt - w.shownAt;
  return total > 0 ? Math.max(0, (now - w.shownAt) / total) : null;
}

/** Tempo trascorso sulla parola corrente. */
export function wordElapsedMs(s: MatchState, now: number): number {
  if (!s.word || s.phase !== 'playing') return 0;
  return Math.max(0, now - s.word.startedAt);
}

/** Maschera della parola corrente (null = lettera nascosta). In pausa mostra la parola intera. */
export function currentMask(s: MatchState, now: number): (string | null)[] | null {
  if (!s.word) return null;
  if (s.phase !== 'playing') return [...s.word.quiz.word];
  const vis = visiblePositions({ order: s.word.order }, wordElapsedMs(s, now), s.rules.revealIntervalMs);
  return maskWord(s.word.quiz.word, vis);
}

/** Prossimo istante in cui lo stato cambia da solo (per timer e allarmi del server). */
export function nextDeadline(s: MatchState): number | null {
  if (s.phase === 'over') return null;
  if (s.phase === 'playing' && s.word) return s.word.startedAt + s.players[s.active]!.remainingMs;
  return s.phaseUntil;
}

/** Fa avanzare lo stato fino a `now`: fine del countdown, fine della pausa, tempo scaduto. */
export function tick(s: MatchState, deck: Deck, now: number): MatchState {
  let cur = s;
  for (let guard = 0; guard < 8; guard++) {
    const due = nextDeadline(cur);
    if (due === null || now < due) return cur;
    if (cur.phase === 'countdown' || cur.phase === 'feedback') cur = beginWord(cur, deck, due);
    else if (cur.phase === 'playing') cur = timeout(cur, due);
  }
  return cur;
}

function beginWord(s: MatchState, deck: Deck, at: number): MatchState {
  const deckIndex = s.nextDeckIndex;
  const quiz = deck(deckIndex);
  const order = planReveal(quiz.word.length, seededRandom((s.seed ^ Math.imul(deckIndex + 1, 0x9e3779b1)) >>> 0)).order;
  const startedAt = at + readingDelayMs(quiz.clue, s.rules);
  return {
    ...s,
    phase: 'playing',
    phaseUntil: null,
    nextDeckIndex: deckIndex + 1,
    word: { deckIndex, quiz, order, shownAt: at, startedAt, wrong: 0 },
  };
}

function closeWord(s: MatchState, outcome: WordOutcome, at: number): { s: MatchState; result: WordResult } {
  const w = s.word!;
  // An answer during the reading time costs no time.
  const elapsed = Math.min(Math.max(0, at - w.startedAt), s.players[s.active]!.remainingMs);
  const revealed = visiblePositions({ order: w.order }, elapsed, s.rules.revealIntervalMs).size;
  const result: WordResult = { quizId: w.quiz.id, word: w.quiz.word, outcome, ms: elapsed, revealed, wrong: w.wrong };
  const players = s.players.map((p, i) => {
    if (i !== s.active) return p;
    const remaining = Math.max(0, p.remainingMs - elapsed);
    return {
      ...p,
      remainingMs: remaining,
      results: [...p.results, result],
      lastSolveRemainingMs: outcome === 'solved' ? remaining : p.lastSolveRemainingMs,
    };
  });
  return { s: { ...s, players }, result };
}

function solvedCount(p: PlayerState): number {
  return p.results.filter((r) => r.outcome === 'solved').length;
}

function timeout(s: MatchState, at: number): MatchState {
  const { s: closed, result } = closeWord(s, 'timeout', at);
  const last = { player: s.active, result };
  if (s.players.length !== 2) return { ...closed, phase: 'over', phaseUntil: null, last, winner: null };
  const other = 1 - s.active;
  const [me, them] = [closed.players[s.active]!, closed.players[other]!];
  if (!s.overtime && solvedCount(me) === solvedCount(them)) {
    // Equal words: the other player still has time and gets one more word (after the usual pause).
    return { ...closed, phase: 'feedback', phaseUntil: at + s.rules.feedbackMs, active: other, last, overtime: true };
  }
  return { ...closed, phase: 'over', phaseUntil: null, last, winner: s.overtime ? tiebreakWinner(closed) : other };
}

/** Equal words: more time left at the last solved word wins; nobody solved anything (or a perfect tie) is a draw. */
function tiebreakWinner(s: MatchState): number | null {
  const [a, b] = s.players.map((p) => p.lastSolveRemainingMs ?? -1) as [number, number];
  return a > b ? 0 : b > a ? 1 : null;
}

export type SubmitResult = 'correct' | 'wrong' | 'ignored';

/** Il giocatore di turno propone una risposta (scritta o riconosciuta dalla voce). */
export function submit(s: MatchState, deck: Deck, text: string, now: number, player = s.active): { state: MatchState; result: SubmitResult } {
  const cur = tick(s, deck, now);
  if (cur.phase !== 'playing' || !cur.word || player !== cur.active) return { state: cur, result: 'ignored' };
  if (!isCorrect(text, cur.word.quiz.word, { accepted: cur.word.quiz.accepted })) {
    return { state: { ...cur, word: { ...cur.word, wrong: cur.word.wrong + 1 } }, result: 'wrong' };
  }
  const { s: closed, result } = closeWord(cur, 'solved', now);
  const last = { player: cur.active, result };
  // Overtime: one more word solved wins the duel straight away.
  if (cur.overtime) return { state: { ...closed, phase: 'over', phaseUntil: null, last, winner: cur.active }, result: 'correct' };
  const next = cur.players.length === 2 ? 1 - cur.active : cur.active;
  return {
    state: { ...closed, phase: 'feedback', phaseUntil: now + cur.rules.feedbackMs, active: next, last },
    result: 'correct',
  };
}

/** Un giocatore abbandona: in duello vince l'altro, in single player la partita finisce. */
export function forfeit(s: MatchState, player: number): MatchState {
  if (s.phase === 'over') return s;
  return { ...s, phase: 'over', phaseUntil: null, winner: s.players.length === 2 ? 1 - player : null };
}

export interface Score {
  solved: number;
  /** Spareggio: tempo residuo all'ultima parola indovinata. */
  tiebreakMs: number;
  wrong: number;
}

export function playerScore(p: PlayerState): Score {
  return {
    solved: p.results.filter((r) => r.outcome === 'solved').length,
    tiebreakMs: p.lastSolveRemainingMs ?? 0,
    wrong: p.results.reduce((n, r) => n + r.wrong, 0),
  };
}

/** Confronto tra punteggi (sfide asincrone, record): >0 se `a` è migliore. */
export function compareScores(a: Score, b: Score): number {
  return a.solved - b.solved || a.tiebreakMs - b.tiebreakMs;
}
