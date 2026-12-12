/**
 * Tournaments: round robin and single elimination, for 3 to 16 players.
 *
 * The same pure functions run in the app (tournaments on one device, saved locally)
 * and on the server (online tournaments between friends, saved in Postgres), so the
 * pairing, bye and standings rules exist only once.
 *
 * A tournament is a plain JSON object. Entrants are stored in seed order: index 0 is
 * the top seed. Online the seed order follows the players' level, offline it is drawn
 * at random; in a knockout bracket the byes go to the top seeds.
 */
import { compareScores, type Score } from './match-state';

export type TournamentFormat = 'round-robin' | 'knockout';
export const TOURNAMENT_FORMATS: readonly TournamentFormat[] = ['round-robin', 'knockout'];

export const TOURNAMENT_MIN_PLAYERS = 3;
/** Upper bound against abuse; users decide how many matches they want below it. */
export const TOURNAMENT_MAX_PLAYERS = 16;

/** Round robin points. */
export const POINTS_WIN = 2;
export const POINTS_DRAW = 1;

export interface TournamentEntrant {
  id: string;
  name: string;
}

/** What a player did in one match: words solved and the tiebreak (time left at the last solved word). */
export type SideScore = Pick<Score, 'solved' | 'tiebreakMs'>;

export interface TournamentMatchResult {
  /** Winner id; null for a round robin draw or when neither player played before the deadline. */
  winner: string | null;
  /** null = that player did not play (deadline passed). */
  a: SideScore | null;
  b: SideScore | null;
}

export interface TournamentMatch {
  /** Stable id: `r<round>-<slot>`. */
  id: string;
  /** 0-based round. */
  round: number;
  /** Position within the round (knockout: position in the bracket). */
  slot: number;
  /** Player ids. In a knockout, null until the previous match is decided. */
  a: string | null;
  b: string | null;
  /** Knockout first round only: `a` goes through without playing. */
  bye: boolean;
  result: TournamentMatchResult | null;
}

export type TournamentEnd = 'complete' | 'early';

export interface Tournament {
  format: TournamentFormat;
  /** Seed order: index 0 is the top seed. */
  entrants: TournamentEntrant[];
  matches: TournamentMatch[];
  /** null while in progress. */
  ended: TournamentEnd | null;
}

const matchId = (round: number, slot: number) => `r${round}-${slot}`;

export function validPlayerCount(n: number): boolean {
  return Number.isInteger(n) && n >= TOURNAMENT_MIN_PLAYERS && n <= TOURNAMENT_MAX_PLAYERS;
}

/** Smallest power of two that holds `n` players. */
export function bracketSize(n: number): number {
  let size = 1;
  while (size < n) size *= 2;
  return size;
}

export function roundCount(format: TournamentFormat, n: number): number {
  return format === 'round-robin' ? (n % 2 === 0 ? n - 1 : n) : Math.log2(bracketSize(n));
}

/** Total matches actually played (byes excluded). */
export function totalMatches(format: TournamentFormat, n: number): number {
  return format === 'round-robin' ? (n * (n - 1)) / 2 : n - 1;
}

/**
 * How many matches one player plays: always n − 1 in a round robin; in a knockout from
 * 1 (out at the first match) up to the number of rounds (the finalists, unless they had a bye).
 */
export function matchesPerPlayer(format: TournamentFormat, n: number): { min: number; max: number } {
  if (format === 'round-robin') return { min: n - 1, max: n - 1 };
  return { min: 1, max: roundCount('knockout', n) };
}

/**
 * Round robin pairings with the circle method: every player meets every other once.
 * With an odd number of players one player rests in each round.
 * Returns, for each round, pairs of entrant indexes.
 */
export function roundRobinRounds(n: number): [number, number][][] {
  const ids = Array.from({ length: n % 2 === 0 ? n : n + 1 }, (_, i) => i);
  const size = ids.length;
  const ghost = n % 2 === 0 ? -1 : n;
  const rounds: [number, number][][] = [];
  for (let r = 0; r < size - 1; r++) {
    const pairs: [number, number][] = [];
    for (let i = 0; i < size / 2; i++) {
      let x = ids[i]!;
      let y = ids[size - 1 - i]!;
      if (x === ghost || y === ghost) continue;
      // Alternate who is listed first (who starts on a shared device) for the fixed player.
      if (i === 0 && r % 2 === 1) [x, y] = [y, x];
      pairs.push([x, y]);
    }
    rounds.push(pairs);
    // Keep the first player fixed and rotate the others clockwise.
    ids.splice(1, 0, ids.pop()!);
  }
  return rounds;
}

/**
 * Standard bracket order for `size` slots (a power of two): seeds 1 and 2 can only meet
 * in the final, 1–4 in the semifinals, and so on. Returns 1-based seeds, e.g. size 8:
 * [1, 8, 4, 5, 2, 7, 3, 6] → matches 1v8, 4v5, 2v7, 3v6.
 */
export function bracketOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}

export function createTournament(format: TournamentFormat, entrants: readonly TournamentEntrant[]): Tournament {
  if (!TOURNAMENT_FORMATS.includes(format)) throw new Error('Unknown tournament format');
  if (!validPlayerCount(entrants.length)) throw new Error(`From ${TOURNAMENT_MIN_PLAYERS} to ${TOURNAMENT_MAX_PLAYERS} players`);
  if (new Set(entrants.map((e) => e.id)).size !== entrants.length) throw new Error('Duplicate player');
  const list = entrants.map((e) => ({ id: e.id, name: e.name }));
  const matches: TournamentMatch[] = [];
  if (format === 'round-robin') {
    roundRobinRounds(list.length).forEach((pairs, round) => pairs.forEach(([x, y], slot) => {
      matches.push({ id: matchId(round, slot), round, slot, a: list[x]!.id, b: list[y]!.id, bye: false, result: null });
    }));
    return { format, entrants: list, matches, ended: null };
  }
  const size = bracketSize(list.length);
  const order = bracketOrder(size);
  const rounds = Math.log2(size);
  for (let round = 0; round < rounds; round++) {
    const slots = size >> (round + 1);
    for (let slot = 0; slot < slots; slot++) {
      if (round > 0) {
        matches.push({ id: matchId(round, slot), round, slot, a: null, b: null, bye: false, result: null });
        continue;
      }
      const sa = order[slot * 2]!;
      const sb = order[slot * 2 + 1]!;
      // The top seed of the pair is always listed first; a missing seed is a bye.
      const a = list[Math.min(sa, sb) - 1]!.id;
      const bSeed = Math.max(sa, sb);
      const b = bSeed <= list.length ? list[bSeed - 1]!.id : null;
      matches.push({ id: matchId(round, slot), round, slot, a, b, bye: b === null, result: null });
    }
  }
  let t: Tournament = { format, entrants: list, matches, ended: null };
  for (const m of t.matches.filter((x) => x.bye)) t = applyResult(t, m.id, { winner: m.a, a: null, b: null });
  return t;
}

/** Seed index of a player (0 = top seed). */
export function seedOf(t: Tournament, id: string): number {
  return t.entrants.findIndex((e) => e.id === id);
}

/**
 * Decides a match from the two players' scores (null = did not play before the deadline).
 * More words solved wins; on equal words, more time left at the last solved word wins.
 * A perfect tie is a draw in a round robin; in a knockout someone must go through, so the
 * higher seed does, as it also does when neither player played.
 */
export function decideMatch(t: Tournament, m: Pick<TournamentMatch, 'a' | 'b'>, a: SideScore | null, b: SideScore | null): TournamentMatchResult {
  if (!m.a || !m.b) throw new Error('Match not ready');
  const higher = seedOf(t, m.a) <= seedOf(t, m.b) ? m.a : m.b;
  let winner: string | null;
  if (a && b) {
    const c = compareScores({ ...a, wrong: 0 }, { ...b, wrong: 0 });
    winner = c > 0 ? m.a : c < 0 ? m.b : null;
  } else if (a) winner = m.a;
  else if (b) winner = m.b;
  else winner = null;
  if (winner === null && t.format === 'knockout') winner = higher;
  return { winner, a, b };
}

function applyResult(t: Tournament, id: string, result: TournamentMatchResult): Tournament {
  const matches = t.matches.map((m) => (m.id === id ? { ...m, result } : m));
  const done = matches.find((m) => m.id === id)!;
  if (t.format === 'knockout' && result.winner) {
    const next = matches.findIndex((m) => m.round === done.round + 1 && m.slot === done.slot >> 1);
    if (next >= 0) {
      const side = done.slot % 2 === 0 ? 'a' : 'b';
      matches[next] = { ...matches[next]!, [side]: result.winner };
    }
  }
  const updated = { ...t, matches };
  return { ...updated, ended: matches.every((m) => m.result) ? 'complete' : t.ended };
}

/** Records the result of a match that is ready to be played. */
export function recordResult(t: Tournament, id: string, result: TournamentMatchResult): Tournament {
  const m = t.matches.find((x) => x.id === id);
  if (!m) throw new Error('Unknown match');
  if (t.ended) throw new Error('Tournament is over');
  if (m.result || !m.a || !m.b) throw new Error('Match not playable');
  if (result.winner !== null && result.winner !== m.a && result.winner !== m.b) throw new Error('Winner is not in the match');
  if (result.winner === null && t.format === 'knockout') throw new Error('A knockout match needs a winner');
  return applyResult(t, id, result);
}

/** Matches whose two players are known and that still need to be played, in playing order. */
export function playableMatches(t: Tournament): TournamentMatch[] {
  if (t.ended) return [];
  return t.matches.filter((m) => !m.result && m.a && m.b).sort((x, y) => x.round - y.round || x.slot - y.slot);
}

/** Next match to play on a shared device: the earliest round first. */
export function nextMatch(t: Tournament): TournamentMatch | null {
  return playableMatches(t)[0] ?? null;
}

/** The round being played: the earliest one with a match still to play, or null when over. */
export function currentRound(t: Tournament): number | null {
  const open = t.matches.filter((m) => !m.result);
  return t.ended || !open.length ? null : Math.min(...open.map((m) => m.round));
}

/** Ends the tournament now ("Concludi ora"): the standings at this point become final. */
export function endEarly(t: Tournament): Tournament {
  if (t.ended) return t;
  return { ...t, ended: t.matches.every((m) => m.result) ? 'complete' : 'early' };
}

export interface StandingRow {
  id: string;
  name: string;
  played: number;
  wins: number;
  draws: number;
  losses: number;
  /** Round robin points (2 per win, 1 per draw). */
  points: number;
  /** Words solved over all matches: the round robin tiebreak. */
  solved: number;
  /** Knockout: furthest round reached (0-based); equal to the round count for the champion. */
  reached: number;
  /** Knockout: still in the bracket. */
  alive: boolean;
  /** 1-based position; equal rows share it. */
  rank: number;
}

/**
 * Standings. Round robin: points, then words solved. Knockout: furthest round reached,
 * then still in the bracket, then wins, then words solved (so the champion is first and the finalist second, and
 * after an early end the players still in come first).
 */
export function standings(t: Tournament): StandingRow[] {
  const rows = new Map<string, StandingRow>(t.entrants.map((e) => [e.id, {
    id: e.id, name: e.name, played: 0, wins: 0, draws: 0, losses: 0, points: 0, solved: 0, reached: 0, alive: true, rank: 0,
  }]));
  for (const m of t.matches) {
    for (const side of ['a', 'b'] as const) {
      const id = m[side];
      if (id) rows.get(id)!.reached = Math.max(rows.get(id)!.reached, m.round);
    }
    if (!m.result || m.bye || !m.a || !m.b) continue;
    const { winner } = m.result;
    for (const side of ['a', 'b'] as const) {
      const row = rows.get(m[side]!)!;
      const score = m.result[side];
      if (score) {
        row.played++;
        row.solved += score.solved;
      }
      if (winner === row.id) {
        row.wins++;
        row.points += POINTS_WIN;
      } else if (winner === null) {
        // Both played and tied: a draw. Neither played: no points for anyone.
        if (m.result.a && m.result.b) {
          row.draws++;
          row.points += POINTS_DRAW;
        } else row.losses++;
      } else {
        row.losses++;
        if (t.format === 'knockout') row.alive = false;
      }
    }
  }
  const champion = t.format === 'knockout' ? t.matches.find((m) => m.round === roundCount('knockout', t.entrants.length) - 1)?.result?.winner : null;
  if (champion) rows.get(champion)!.reached = roundCount('knockout', t.entrants.length);
  const key = (r: StandingRow) => (t.format === 'round-robin' ? [r.points, r.solved] : [r.reached, Number(r.alive), r.wins, r.solved]);
  const cmp = (x: StandingRow, y: StandingRow) => {
    const kx = key(x);
    const ky = key(y);
    for (let i = 0; i < kx.length; i++) if (kx[i] !== ky[i]) return ky[i]! - kx[i]!;
    return 0;
  };
  const sorted = [...rows.values()].sort((x, y) => cmp(x, y) || seedOf(t, x.id) - seedOf(t, y.id));
  sorted.forEach((r, i) => {
    r.rank = i > 0 && cmp(sorted[i - 1]!, r) === 0 ? sorted[i - 1]!.rank : i + 1;
  });
  return sorted;
}

/**
 * Winner of a finished tournament: the knockout champion, or the round robin leader when
 * nobody is level with them. null while in progress, after an early end or with a tie at the top.
 */
export function tournamentWinner(t: Tournament): string | null {
  if (t.ended !== 'complete') return null;
  const s = standings(t);
  if (t.format === 'knockout') return s[0]!.id;
  return s[1] && s[1].rank === 1 ? null : s[0]!.id;
}

/** Matches actually played so far (byes excluded). */
export function playedMatches(t: Tournament): number {
  return t.matches.filter((m) => m.result && !m.bye).length;
}

/** The format can still be changed while no match has been played (byes don't count). */
export function canChangeFormat(t: Tournament): boolean {
  return !t.ended && playedMatches(t) === 0;
}

/**
 * Renames entrants (id → new name), always allowed, also after the end: ids, seeds and
 * results stay as they are. Names are trimmed and must stay non-empty and distinct.
 */
export function renameEntrants(t: Tournament, names: Readonly<Record<string, string>>): Tournament {
  const entrants = t.entrants.map((e) => {
    const name = names[e.id]?.trim() ?? e.name;
    if (!name) throw new Error('Empty player name');
    return { ...e, name };
  });
  if (new Set(entrants.map((e) => e.name.toLocaleLowerCase())).size !== entrants.length) throw new Error('Duplicate player name');
  return { ...t, entrants };
}

/**
 * Switches format before any match is played: the schedule or bracket is rebuilt with
 * the same entrants in the same seed order.
 */
export function changeFormat(t: Tournament, format: TournamentFormat): Tournament {
  if (format === t.format) return t;
  if (!canChangeFormat(t)) throw new Error('Matches already played');
  return createTournament(format, t.entrants);
}

/** Shuffles entrants (Fisher–Yates) to draw the seeds of a tournament played on one device. */
export function drawSeeds<T>(entrants: readonly T[], random: () => number = Math.random): T[] {
  const out = [...entrants];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
