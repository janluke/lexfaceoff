/**
 * A game in differita played on the server ("run"): one player, words fixed by the server.
 * Duels in differita, challenges and online tournament matches all use it, so the client
 * never holds the words: like the live duel it gets the redacted view, letters pushed by the
 * server, and its attempts are checked here. Pure logic: the SoloRun Durable Object drives it.
 */
import {
  createMatch, forfeit, nextDeadline, nextRevealDeadline, playerScore, redactMatch, startMatch, submit, tick,
  type Deck, type MatchState, type RedactedMatch, type Score, type SubmitResult, type WordOutcome,
} from './match-state';
import { judgeGame, type TimedWord } from './suspicion';

/**
 * What happened in the game (letters follow from when each word appeared): the recording the design
 * doc asks for. It is deleted once the result is stored; only outcome and seconds per word remain.
 */
export type RunEvent =
  | { at: number; e: 'word'; i: number }
  | { at: number; e: 'attempt'; i: number; text: string[]; voice: boolean; result: SubmitResult }
  | { at: number; e: 'close'; i: number; outcome: WordOutcome }
  | { at: number; e: 'quit' };

/** Recording cap, so a client spamming attempts can't grow it without limit. */
export const MAX_RUN_EVENTS = 600;

export interface RunState {
  match: MatchState;
  events: RunEvent[];
}

/** Messages from the client of a run. */
export type RunClientMsg =
  | { t: 'start' }
  /** Leaving during the countdown: no word was shown yet, so the game can be played later. */
  | { t: 'cancel' }
  | { t: 'submit'; text: string | string[]; voice?: boolean }
  | { t: 'quit' }
  | { t: 'ping'; c: number };

/** Messages from the server of a run. */
export type RunServerMsg =
  | { t: 'run'; match: RedactedMatch; serverNow: number }
  | { t: 'answer'; result: SubmitResult; serverNow: number }
  | { t: 'pong'; c: number; s: number }
  | { t: 'error'; code: 'not-found' | 'forbidden' | 'bad-request' };

/** Result of a finished run, as stored for the duel, challenge or tournament match. */
export interface RunResult {
  score: Score;
  /** Outcome and milliseconds per word; `q` is the full quiz id (stored on the server only). */
  words: { q: string; outcome: WordOutcome; ms: number }[];
  /** Left before the end (time still on the clock). */
  abandoned: boolean;
  judged: ReturnType<typeof judgeGame>;
}

export class Run {
  constructor(private deck: Deck, public state: RunState) {}

  static create(deck: Deck, player: { id: string; name: string }, seed: number): Run {
    return new Run(deck, { match: createMatch({ players: [player], seed }), events: [] });
  }

  /** The player is ready (microphone asked): the countdown starts. Idempotent. */
  start(now: number) {
    this.apply(startMatch(this.state.match, now), now);
  }

  /** Back to before the start, only while no word has been shown (countdown). */
  cancel(now: number) {
    const m = tick(this.state.match, this.deck, now);
    if (m.phase === 'countdown' && !m.word) this.state = { ...this.state, match: { ...m, phaseUntil: null } };
  }

  submit(text: string | readonly string[], now: number, voice = false): SubmitResult {
    const prev = this.state.match;
    if (prev.phase === 'over') return 'ignored';
    const candidates = (typeof text === 'string' ? [text] : text).slice(0, 5).map((c) => String(c).slice(0, 60));
    const ticked = tick(prev, this.deck, now);
    this.apply(ticked, now);
    const r = submit(ticked, this.deck, candidates, now, 0, voice);
    if (ticked.word && r.result !== 'ignored') {
      this.record({ at: now, e: 'attempt', i: ticked.word.deckIndex, text: candidates, voice, result: r.result });
    }
    this.apply(r.state, now);
    return r.result;
  }

  quit(now: number) {
    if (this.state.match.phase === 'over') return;
    this.record({ at: now, e: 'quit' });
    this.apply(forfeit(tick(this.state.match, this.deck, now), 0), now);
  }

  /** Advances the time; true if the state changed. */
  tick(now: number): boolean {
    const prev = this.state.match;
    this.apply(tick(prev, this.deck, now), now);
    return this.state.match !== prev;
  }

  /** When the server must wake up: end of a phase, time out, or the next letter to push. */
  nextAlarm(now: number): number | null {
    const m = this.state.match;
    const deadline = nextDeadline(m);
    const reveal = nextRevealDeadline(m, now);
    if (deadline === null) return reveal;
    if (reveal === null) return deadline;
    return Math.min(deadline, reveal);
  }

  view(now: number): RedactedMatch {
    return redactMatch(this.state.match, now);
  }

  get over(): boolean {
    return this.state.match.phase === 'over';
  }

  /** The result to store, once the game is over. */
  result(): RunResult | null {
    const m = this.state.match;
    if (m.phase !== 'over') return null;
    const p = m.players[0]!;
    const shown = new Map<number, number>();
    const closed = new Map<number, number>();
    for (const ev of this.state.events) {
      if (ev.e === 'word') shown.set(ev.i, ev.at);
      else if (ev.e === 'close') closed.set(ev.i, ev.at);
    }
    const timed: TimedWord[] = p.results.map((r, i) => ({
      level: this.deck(i).level,
      outcome: r.outcome,
      sinceShownMs: (closed.get(i) ?? Infinity) - (shown.get(i) ?? 0),
      revealed: r.revealed,
    }));
    return {
      score: playerScore(p),
      words: p.results.map((r) => ({ q: r.quizId, outcome: r.outcome, ms: Math.round(r.ms) })),
      abandoned: p.remainingMs > 0,
      judged: judgeGame(timed),
    };
  }

  /** Moves to `next`, recording words that appeared or closed in between. */
  private apply(next: MatchState, now: number) {
    const prev = this.state.match;
    if (next === prev) return;
    const before = prev.players[0]!.results.length;
    const after = next.players[0]!.results;
    for (let i = before; i < after.length; i++) this.record({ at: now, e: 'close', i, outcome: after[i]!.outcome });
    if (next.word && next.word.deckIndex !== prev.word?.deckIndex) this.record({ at: next.word.shownAt, e: 'word', i: next.word.deckIndex });
    this.state = { ...this.state, match: next };
  }

  private record(ev: RunEvent) {
    if (this.state.events.length < MAX_RUN_EVENTS) this.state.events.push(ev);
  }
}
