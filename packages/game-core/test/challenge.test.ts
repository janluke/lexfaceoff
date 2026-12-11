import { describe, expect, it } from 'vitest';
import { scoreEntry } from '../src';

describe('scoreEntry', () => {
  const ids = ['a1', 'b2', 'c3'];
  it('conta le parole e calcola lo spareggio', () => {
    const r = scoreEntry([
      { q: 'a1', outcome: 'solved', ms: 5000 },
      { q: 'b2', outcome: 'timeout', ms: 1000 },
      { q: 'c3', outcome: 'solved', ms: 4000 },
      { q: 'zz', outcome: 'timeout', ms: 50_000 },
    ], ids, 60_000);
    expect(r).toMatchObject({ ok: true, solved: 2, tiebreakMs: 50_000 });
  });
  it('rifiuta parole fuori ordine o tempi impossibili', () => {
    expect(scoreEntry([{ q: 'b2', outcome: 'solved', ms: 1 }], ids, 60_000).ok).toBe(false);
    expect(scoreEntry([{ q: 'a1', outcome: 'solved', ms: 90_000 }], ids, 60_000).ok).toBe(false);
    expect(scoreEntry([{ q: 'a1', outcome: 'boh', ms: 1 }], ids, 60_000).ok).toBe(false);
    expect(scoreEntry('x', ids, 60_000).ok).toBe(false);
  });
});
