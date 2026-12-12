import { describe, expect, it } from 'vitest';
import {
  bracketOrder, canChangeFormat, changeFormat, createTournament, currentRound, decideMatch, drawSeeds, endEarly, matchesPerPlayer, nextMatch,
  playableMatches, playedMatches, recordResult, renameEntrants, roundRobinRounds, seededRandom, standings, totalMatches, tournamentWinner,
  type SideScore, type Tournament,
} from '../src';

const players = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `P${i + 1}` }));
const s = (solved: number, tiebreakMs = 0): SideScore => ({ solved, tiebreakMs });

/** Plays every match: the higher seed always wins with `solved` words. */
function playAll(t: Tournament, solved = 5): Tournament {
  for (let m = nextMatch(t); m; m = nextMatch(t)) t = recordResult(t, m.id, decideMatch(t, m, s(solved), s(solved - 1)));
  return t;
}

describe('round robin', () => {
  it('pairs every player with every other exactly once', () => {
    for (let n = 3; n <= 16; n++) {
      const rounds = roundRobinRounds(n);
      expect(rounds).toHaveLength(n % 2 ? n : n - 1);
      const seen = new Set<string>();
      for (const round of rounds) {
        const inRound = round.flat();
        expect(new Set(inRound).size).toBe(inRound.length);
        for (const [x, y] of round) seen.add([x, y].sort((p, q) => p - q).join('-'));
      }
      expect(seen.size).toBe(totalMatches('round-robin', n));
    }
  });

  it('ranks by points, then by words solved', () => {
    let t = createTournament('round-robin', players(3));
    const [m1, m2, m3] = t.matches;
    const byId = (m: typeof m1) => (id: string) => (m!.a === id ? 'a' : 'b');
    // p1 beats everyone, p2 and p3 draw.
    for (const m of [m1!, m2!, m3!]) {
      const ids = [m.a!, m.b!];
      if (ids.includes('p1')) {
        const p1a = byId(m)('p1') === 'a';
        t = recordResult(t, m.id, decideMatch(t, m, p1a ? s(9) : s(3), p1a ? s(3) : s(9)));
      } else t = recordResult(t, m.id, decideMatch(t, m, s(4, 100), s(4, 100)));
    }
    const table = standings(t);
    expect(table.map((r) => r.id)).toEqual(['p1', 'p2', 'p3']);
    expect(table[0]).toMatchObject({ points: 4, wins: 2, solved: 18, rank: 1 });
    expect(table[1]).toMatchObject({ points: 1, draws: 1, solved: 7, rank: 2 });
    expect(table[2]).toMatchObject({ points: 1, draws: 1, solved: 7, rank: 2 });
    expect(t.ended).toBe('complete');
    expect(tournamentWinner(t)).toBe('p1');
  });

  it('gives no points when neither player played before the deadline', () => {
    let t = createTournament('round-robin', players(4));
    const m = nextMatch(t)!;
    t = recordResult(t, m.id, decideMatch(t, m, null, null));
    const rows = standings(t).filter((r) => r.id === m.a || r.id === m.b);
    expect(rows.every((r) => r.points === 0 && r.played === 0 && r.losses === 1)).toBe(true);
  });

  it('a player who played beats one who did not', () => {
    const t = createTournament('round-robin', players(4));
    const m = nextMatch(t)!;
    expect(decideMatch(t, m, null, s(0)).winner).toBe(m.b);
  });
});

describe('knockout', () => {
  it('uses the standard bracket order', () => {
    expect(bracketOrder(8)).toEqual([1, 8, 4, 5, 2, 7, 3, 6]);
    expect(bracketOrder(4)).toEqual([1, 4, 2, 3]);
  });

  it('with 6 players the top 2 seeds skip the first round', () => {
    const t = createTournament('knockout', players(6));
    const first = t.matches.filter((m) => m.round === 0);
    expect(first.filter((m) => m.bye).map((m) => m.a)).toEqual(['p1', 'p2']);
    expect(playableMatches(t).map((m) => [m.a, m.b])).toEqual([['p4', 'p5'], ['p3', 'p6']]);
    // The byes are already in the semifinals.
    const semis = t.matches.filter((m) => m.round === 1);
    expect(semis.map((m) => m.a)).toEqual(['p1', 'p2']);
    expect(currentRound(t)).toBe(0);
  });

  it('plays out to a champion, n − 1 matches in all', () => {
    for (let n = 3; n <= 16; n++) {
      let t = createTournament('knockout', players(n));
      let played = 0;
      for (let m = nextMatch(t); m; m = nextMatch(t)) {
        t = recordResult(t, m.id, decideMatch(t, m, s(3), s(5)));
        played++;
      }
      expect(played).toBe(totalMatches('knockout', n));
      expect(t.ended).toBe('complete');
      const table = standings(t);
      expect(tournamentWinner(t)).toBe(table[0]!.id);
      expect(table.filter((r) => r.alive)).toHaveLength(1);
      expect(Math.max(...table.map((r) => r.played))).toBeLessThanOrEqual(matchesPerPlayer('knockout', n).max);
    }
  });

  it('16 players: finalists play at most 4 matches', () => {
    expect(matchesPerPlayer('knockout', 16)).toEqual({ min: 1, max: 4 });
    expect(matchesPerPlayer('round-robin', 16)).toEqual({ min: 15, max: 15 });
  });

  it('a perfect tie or a double no-show sends the higher seed through', () => {
    const t = createTournament('knockout', players(4));
    const m = nextMatch(t)!; // p1 v p4
    expect(decideMatch(t, { a: m.b, b: m.a }, s(3, 10), s(3, 10)).winner).toBe('p1');
    expect(decideMatch(t, m, null, null).winner).toBe('p1');
    expect(() => recordResult(t, m.id, { winner: null, a: null, b: null })).toThrow();
  });
});

describe('early end and validation', () => {
  it('"Concludi ora" freezes the standings', () => {
    let t = createTournament('knockout', players(5));
    const m = nextMatch(t)!;
    t = recordResult(t, m.id, decideMatch(t, m, s(1), s(2)));
    t = endEarly(t);
    expect(t.ended).toBe('early');
    expect(nextMatch(t)).toBeNull();
    expect(tournamentWinner(t)).toBeNull();
    expect(() => recordResult(t, t.matches[1]!.id, { winner: null, a: null, b: null })).toThrow();
    // Players still in come before the one knocked out, who is alone in last place.
    const table = standings(t);
    expect(table.at(-1)!.id).toBe(m.a);
    expect(table.filter((r) => r.rank === table.at(-1)!.rank)).toHaveLength(1);
  });

  it('accepts 3 to 16 distinct players', () => {
    expect(() => createTournament('round-robin', players(2))).toThrow();
    expect(() => createTournament('knockout', players(17))).toThrow();
    expect(() => createTournament('knockout', [...players(3), { id: 'p1', name: 'X' }])).toThrow();
    expect(playAll(createTournament('round-robin', players(16))).ended).toBe('complete');
  });

  it('draws seeds as a permutation', () => {
    const drawn = drawSeeds(players(10), seededRandom(7));
    expect(drawn.map((p) => p.id).sort()).toEqual(players(10).map((p) => p.id).sort());
  });
});

describe('editing', () => {
  it('renames players keeping ids, seeds and results', () => {
    let t = createTournament('round-robin', players(4));
    const m = nextMatch(t)!;
    t = recordResult(t, m.id, decideMatch(t, m, s(3), s(1)));
    const r = renameEntrants(t, { p2: '  Anna ', p3: 'Bruno' });
    expect(r.entrants.map((e) => e.name)).toEqual(['P1', 'Anna', 'Bruno', 'P4']);
    expect(r.matches).toEqual(t.matches);
    expect(standings(r).find((x) => x.id === 'p2')!.name).toBe('Anna');
  });

  it('renames also after the end', () => {
    const t = playAll(createTournament('knockout', players(3)));
    expect(t.ended).toBe('complete');
    expect(renameEntrants(t, { p1: 'Zoe' }).entrants[0]!.name).toBe('Zoe');
  });

  it('rejects empty or duplicate names', () => {
    const t = createTournament('round-robin', players(3));
    expect(() => renameEntrants(t, { p1: ' ' })).toThrow();
    expect(() => renameEntrants(t, { p1: 'p2' })).toThrow();
  });

  it('changes format while no match has been played, byes aside', () => {
    const t = createTournament('round-robin', players(9));
    expect(canChangeFormat(t)).toBe(true);
    const k = changeFormat(t, 'knockout');
    expect(k.format).toBe('knockout');
    expect(k.entrants).toEqual(t.entrants);
    expect(playedMatches(k)).toBe(0);
    expect(k.matches.filter((m) => m.bye)).toHaveLength(7);
    // Byes don't count as played: a knockout with byes can go back to round robin.
    expect(canChangeFormat(k)).toBe(true);
    expect(changeFormat(k, 'round-robin')).toEqual(t);
  });

  it('locks the format after the first match', () => {
    let t = createTournament('knockout', players(5));
    const m = nextMatch(t)!;
    t = recordResult(t, m.id, decideMatch(t, m, s(3), s(1)));
    expect(canChangeFormat(t)).toBe(false);
    expect(() => changeFormat(t, 'round-robin')).toThrow();
    expect(changeFormat(t, 'knockout')).toBe(t);
  });
});
