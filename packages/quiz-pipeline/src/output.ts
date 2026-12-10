import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeWord } from '@lexfaceoff/game-core';
import type { Usage } from './claude';
import { toCsv } from './csv';
import type { Rejected } from './pipeline';
import type { LexiconEntry, Quiz } from './types';

export function readLexicon(path: string): LexiconEntry[] {
  if (!existsSync(path)) throw new Error('Lessico mancante: esegui prima `pnpm prepare-lexicon`');
  return readFileSync(path, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as LexiconEntry);
}

/** Parole già provate nei lotti salvati (accettate o scartate): non si ripetono. */
export function usedWords(dirs: string[]): Set<string> {
  const out = new Set<string>();
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const d of readdirSync(dir)) {
      const f = join(dir, d, 'quizzes.json');
      if (existsSync(f)) for (const q of JSON.parse(readFileSync(f, 'utf8')) as Quiz[]) out.add(q.norm);
      const r = join(dir, d, 'rejected.json');
      if (existsSync(r)) for (const x of JSON.parse(readFileSync(r, 'utf8')) as Rejected[]) out.add(normalizeWord(x.word));
    }
  }
  return out;
}

export function writeBatch(opts: {
  outDir: string;
  batch: string;
  quizzes: Quiz[];
  rejected: Rejected[];
  usage: { generation: Usage; solver: Usage };
  tried: number;
  details: string[];
  startedAt: number;
}): string {
  const { outDir, quizzes, rejected } = opts;
  mkdirSync(outDir, { recursive: true });
  quizzes.sort((a, b) => a.difficulty.score - b.difficulty.score);
  writeFileSync(join(outDir, 'quizzes.json'), JSON.stringify(quizzes, null, 1) + '\n');
  writeFileSync(join(outDir, 'rejected.json'), JSON.stringify(rejected, null, 1) + '\n');
  writeFileSync(
    join(outDir, 'review.csv'),
    toCsv([
      ['livello', 'parola', 'lettere', 'definizione', 'significato', 'livello_richiesto', 'livello_definizione', 'zipf', 'prima_risposta_giusta', 'id'],
      ...quizzes.map((q) => [
        q.difficulty.level,
        q.word,
        q.length,
        q.clue,
        q.sense,
        q.targetLevel,
        q.difficulty.clueRating ?? '',
        q.zipf,
        q.verification.solvedFirst,
        q.id,
      ]),
    ]),
  );
  const g = opts.usage.generation;
  const s = opts.usage.solver;
  const levels = [1, 2, 3, 4, 5].map((l) => `${l}: ${quizzes.filter((q) => q.difficulty.level === l).length}`).join(', ');
  const reasons = new Map<string, number>();
  for (const r of rejected) {
    const k = r.reason.split(':')[0]!;
    reasons.set(k, (reasons.get(k) ?? 0) + 1);
  }
  const report = `# Lotto ${opts.batch}

- Data: ${new Date().toISOString()}
- Parole provate: ${opts.tried}
- Quiz accettati: ${quizzes.length} (${Math.round((100 * quizzes.length) / Math.max(1, opts.tried))}%)
- Per livello: ${levels}
- Risolti alla prima risposta dal risolutore: ${quizzes.filter((q) => q.verification.solvedFirst).length}
- Scartati: ${rejected.length} (${[...reasons].map(([k, v]) => `${k}: ${v}`).join('; ')})
${opts.details.map((d) => `- ${d}`).join('\n')}
- Chiamate: ${g.calls} generazione, ${s.calls} verifica
- Token: input ${g.input + s.input}, output ${g.output + s.output}, letti dalla cache ${g.cacheRead + s.cacheRead}
- Spesa stimata: $${(g.dollars + s.dollars).toFixed(2)} (generazione $${g.dollars.toFixed(2)}, verifica $${s.dollars.toFixed(2)})
- Tempo: ${((Date.now() - opts.startedAt) / 1000).toFixed(0)} s
`;
  writeFileSync(join(outDir, 'report.md'), report);
  return report;
}
