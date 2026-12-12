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
 * sempre in parità di parole. A parità vince chi aveva più tempo rimasto all'ultima parola
 * indovinata: se è l'altro, ha già vinto. Se invece è indietro (o nessuno ha indovinato nulla)
 * il gioco si ferma (`hold`, per spiegare la regola) e poi l'altro gioca una parola in più col
 * suo tempo (`overtime`): se la indovina vince, altrimenti vince chi era avanti, o è pareggio
 * se nessuno aveva indovinato nulla.
 * Chi esaurisce il tempo avendo una parola in meno dell'avversario perde.
 */
import { DEFAULT_RULES, readingDelayMs, type GameRules } from './rules';
import { findAnswerInTranscript } from './match';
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

/** `hold`: duel stopped before the extra word, until the player who gets it continues (or `holdMaxMs` passes). */
export type Phase = 'countdown' | 'playing' | 'feedback' | 'hold' | 'over';

/** How a duel ended. */
export type MatchEnd = 'timeout' | 'tiebreak' | 'extraWord' | 'draw' | 'forfeit';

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
  /** Fine della fase corrente se a tempo (countdown, feedback, hold). */
  phaseUntil: number | null;
  /** Prossima posizione libera nel mazzo. */
  nextDeckIndex: number;
  word: CurrentWord | null;
  /** Ultimo esito, per mostrare la parola durante la pausa. */
  last: { player: number; result: WordResult } | null;
  /** In duello: indice del vincitore, null se pareggio. In single player resta null. */
  winner: number | null;
  /**
   * Duel: whoever started ran out of time on equal words while ahead on the tiebreak (or with
   * nothing solved), so the other player gets one more word. Optional for older snapshots.
   */
  overtime?: boolean;
  /** Duel over: how it was decided. */
  end?: MatchEnd;
}

export interface MatchRules extends GameRules {
  /** Pausa dopo una parola indovinata (orologi fermi), in ms. */
  feedbackMs: number;
  /** Conto alla rovescia iniziale, in ms. */
  countdownMs: number;
  /** Longest stop before the extra word of a duel, if nobody continues (a player may be gone), in ms. */
  holdMaxMs: number;
}

export const DEFAULT_MATCH_RULES: MatchRules = {
  ...DEFAULT_RULES,
  feedbackMs: 600,
  countdownMs: 3000,
  holdMaxMs: 30_000,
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

/** Tempo residuo del giocatore `i` all'istante `now`. Va bene anche sulla vista oscurata (online). */
export function remainingMs(s: MatchState | RedactedMatch, i: number, now: number): number {
  const p = s.players[i]!;
  if (s.phase !== 'playing' || i !== s.active || !s.word) return p.remainingMs;
  return Math.max(0, p.remainingMs - Math.max(0, now - s.word.startedAt));
}

/** Whether the clock of player `i` is counting down at `now` (not during the reading time). */
export function clockRunning(s: MatchState | RedactedMatch, i: number, now: number): boolean {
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

/**
 * Prossimo istante in cui compare una nuova lettera della parola corrente, o null se non ce ne sono
 * altre (parola finita di rivelare, o fase non di gioco). Serve al server per risvegliarsi e mandare
 * la lettera nuova: online il client non ha la parola, quindi le lettere le spinge il server.
 */
export function nextRevealDeadline(s: MatchState, now: number): number | null {
  const w = s.word;
  if (s.phase !== 'playing' || !w) return null;
  const total = w.order.length; // lettere rivelabili oltre la prima (l'ultima non si rivela mai)
  if (total === 0) return null;
  const elapsed = Math.max(0, now - w.startedAt);
  const shown = Math.floor(elapsed / s.rules.revealIntervalMs);
  if (shown >= total) return null;
  return w.startedAt + (shown + 1) * s.rules.revealIntervalMs;
}

/**
 * Parola corrente senza i segreti, per il client online: niente parola, niente ordine, niente id
 * (l'id contiene la parola). Resta la definizione, la lunghezza e la maschera delle lettere già
 * rivelate, calcolata dal server a `now`.
 */
export interface RedactedWord {
  deckIndex: number;
  clue: string;
  level: number;
  length: number;
  mask: (string | null)[];
  shownAt: number;
  startedAt: number;
  wrong: number;
}

/**
 * Partita vista dal client online: come MatchState ma con la parola corrente oscurata e senza il seme.
 * The seed never leaves the server: with the quiz archive it gives the whole deck (every word still
 * to come) and the order the letters are revealed in.
 */
export type RedactedMatch = Omit<MatchState, 'word' | 'seed'> & { word: RedactedWord | null };

/**
 * Vista della parola corrente che va bene sia per il client (stato locale completo) sia per
 * l'online (stato oscurato): definizione, lunghezza e maschera, senza la parola. Le schermate
 * leggono questa, non `word.quiz`, così lo stesso codice serve offline e online.
 */
export function wordView(s: MatchState | RedactedMatch, now: number): RedactedWord | null {
  const w = s.word;
  if (!w) return null;
  if ('mask' in w) return w; // già oscurata (online)
  const { order: _order, quiz, ...rest } = w;
  return { ...rest, clue: quiz.clue, level: quiz.level, length: quiz.word.length, mask: currentMask(s as MatchState, now) ?? [] };
}


/**
 * Proietta lo stato nella vista oscurata da mandare ai client online. Le parole già chiuse (nei
 * `results` e in `last`) restano per intero: lì non c'è più niente da nascondere.
 */
export function redactMatch(s: MatchState, now: number): RedactedMatch {
  const { seed: _seed, word: w, ...pub } = s;
  if (!w) return { ...pub, word: null };
  const { order: _order, quiz, ...rest } = w;
  return {
    ...pub,
    word: {
      ...rest,
      clue: quiz.clue,
      level: quiz.level,
      length: quiz.word.length,
      mask: currentMask(s, now) ?? [],
    },
  };
}

/** Fa avanzare lo stato fino a `now`: fine del countdown, fine della pausa, tempo scaduto. */
export function tick(s: MatchState, deck: Deck, now: number): MatchState {
  let cur = s;
  for (let guard = 0; guard < 8; guard++) {
    const due = nextDeadline(cur);
    if (due === null || now < due) return cur;
    if (cur.phase === 'countdown' || cur.phase === 'feedback' || cur.phase === 'hold') cur = beginWord(cur, deck, due);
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
  const over = (winner: number | null, end: MatchEnd): MatchState => ({ ...closed, phase: 'over', phaseUntil: null, last, winner, end });
  if (s.players.length !== 2) return { ...closed, phase: 'over', phaseUntil: null, last, winner: null };
  const other = 1 - s.active;
  if (s.overtime) {
    // The extra word was not solved: whoever was ahead on the tiebreak wins (nobody, if nothing was solved).
    const w = tiebreakWinner(closed);
    return over(w, w === null ? 'draw' : 'tiebreak');
  }
  if (solvedCount(closed.players[s.active]!) !== solvedCount(closed.players[other]!)) return over(other, 'timeout');
  // Equal words: the other player wins if ahead on the tiebreak, otherwise gets one more word.
  if (tiebreakWinner(closed) === other) return over(other, 'tiebreak');
  return { ...closed, phase: 'hold', phaseUntil: at + s.rules.holdMaxMs, active: other, last, overtime: true };
}

/** Equal words: more time left at the last solved word wins; nothing solved (or a perfect tie) is null. */
function tiebreakWinner(s: MatchState): number | null {
  const [a, b] = s.players.map((p) => p.lastSolveRemainingMs ?? -1) as [number, number];
  return a > b ? 0 : b > a ? 1 : null;
}

/** The player who gets the extra word of a duel continues after the stop that explains it. */
export function resume(s: MatchState, deck: Deck, now: number, player = s.active): MatchState {
  const cur = tick(s, deck, now);
  if (cur.phase !== 'hold' || player !== cur.active) return cur;
  return beginWord(cur, deck, now);
}

export type SubmitResult = 'correct' | 'wrong' | 'ignored';

/**
 * Attempt text as it arrives from an online client (untrusted, any JSON value): at most 5 candidates
 * of 60 characters each; anything that is not a string or a list of strings gives no candidate.
 */
export function cleanCandidates(text: unknown): string[] {
  const list = typeof text === 'string' ? [text] : Array.isArray(text) ? text : [];
  return list.filter((c): c is string => typeof c === 'string').slice(0, 5).map((c) => c.slice(0, 60));
}

/**
 * Il giocatore di turno propone una risposta: una parola scritta, oppure il testo riconosciuto dalla
 * voce (anche con più parole, es. "ehm pasticcino"). `text` può essere più candidati: il riconoscitore
 * ne dà spesso 2–3 e si verificano tutti in un colpo solo. Il confronto cerca la risposta dentro ogni
 * candidato, così online il client manda il trascritto grezzo e il controllo resta sul server.
 * `voice`: un tentativo dalla voce che non contiene la risposta viene ignorato, non conta come errore
 * (la voce ascolta di continuo); un testo scritto sbagliato invece conta un errore (uno solo, non per candidato).
 */
export function submit(s: MatchState, deck: Deck, text: string | readonly string[], now: number, player = s.active, voice = false): { state: MatchState; result: SubmitResult } {
  const cur = tick(s, deck, now);
  if (cur.phase !== 'playing' || !cur.word || player !== cur.active) return { state: cur, result: 'ignored' };
  const candidates = typeof text === 'string' ? [text] : text;
  const quiz = cur.word.quiz;
  if (!candidates.some((c) => findAnswerInTranscript(c, quiz.word, { accepted: quiz.accepted }))) {
    if (voice) return { state: cur, result: 'ignored' };
    return { state: { ...cur, word: { ...cur.word, wrong: cur.word.wrong + 1 } }, result: 'wrong' };
  }
  const { s: closed, result } = closeWord(cur, 'solved', now);
  const last = { player: cur.active, result };
  // Overtime: one more word solved wins the duel straight away.
  if (cur.overtime) return { state: { ...closed, phase: 'over', phaseUntil: null, last, winner: cur.active, end: 'extraWord' }, result: 'correct' };
  const next = cur.players.length === 2 ? 1 - cur.active : cur.active;
  return {
    state: { ...closed, phase: 'feedback', phaseUntil: now + cur.rules.feedbackMs, active: next, last },
    result: 'correct',
  };
}

/** Un giocatore abbandona: in duello vince l'altro, in single player la partita finisce. */
export function forfeit(s: MatchState, player: number): MatchState {
  if (s.phase === 'over') return s;
  return { ...s, phase: 'over', phaseUntil: null, winner: s.players.length === 2 ? 1 - player : null, end: 'forfeit' };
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
