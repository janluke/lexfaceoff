// Controlla i fatti nelle definizioni già generate (tutti i lotti in batches/) con Claude.
// Uso: pnpm factcheck --sample 500 [--seed 1] | --all
//        [--model claude-opus-5-5] [--effort low] [--per-request 25] [--no-batch-api] [--out <cartella>] [--dry-run]
// Scrive factcheck.json (tutti gli esiti), factcheck-review.csv (solo errori e dubbi) e report.md.
// Non modifica i lotti: le correzioni si applicano dopo averle riviste.
import { mkdirSync, readFileSync, readdirSync, existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Usage, createClient, runJsonRequests, type Effort, type JsonRequest } from '../claude';
import { OUT_DIR, PACKAGE_DIR, parseArgs } from '../config';
import { toCsv } from '../csv';
import { FACTCHECK_SCHEMA, FACTCHECK_SYSTEM, factcheckUser, type FactcheckInput, type FactcheckItem } from '../factcheck';
import { mulberry32, shuffle } from '../random';
import type { Quiz } from '../types';

const args = parseArgs(process.argv.slice(2));
const str = (k: string, d: string) => (typeof args[k] === 'string' ? (args[k] as string) : d);
const model = str('model', 'claude-opus-5-5');
const effort = str('effort', 'low') as Effort;
const seed = Number(str('seed', '1'));
const perRequest = Number(str('per-request', '25'));
const batchApi = args['no-batch-api'] !== true;
const all = args.all === true;
const sample = Number(str('sample', '500'));
const label = all ? 'tutti' : `campione-${sample}-seme-${seed}`;
const outDir = str('out', join(OUT_DIR, `factcheck-${label}`));

const batchesDir = join(PACKAGE_DIR, 'batches');
const quizzes: Quiz[] = [];
for (const b of readdirSync(batchesDir).sort()) {
  const f = join(batchesDir, b, 'quizzes.json');
  if (existsSync(f)) quizzes.push(...(JSON.parse(readFileSync(f, 'utf8')) as Quiz[]));
}
const chosen = all ? quizzes : shuffle(quizzes, mulberry32(seed)).slice(0, sample);
const byId = new Map(chosen.map((q) => [q.id, q]));

const inputs: FactcheckInput[] = chosen.map((q) => ({ id: q.id, word: q.word, sense: q.sense, clue: q.clue }));
const reqs: JsonRequest[] = [];
for (let i = 0; i < inputs.length; i += perRequest) {
  reqs.push({ id: `fc-${i / perRequest}`, system: FACTCHECK_SYSTEM, user: factcheckUser(inputs.slice(i, i + perRequest)), schema: FACTCHECK_SCHEMA });
}

if (args['dry-run']) {
  console.log(FACTCHECK_SYSTEM);
  console.log(reqs[0]?.user);
  console.log(`${chosen.length} quiz su ${quizzes.length}, ${reqs.length} richieste`);
  process.exit(0);
}

console.log(`Verifica fatti: ${chosen.length} quiz su ${quizzes.length}, ${reqs.length} richieste, ${model} (${effort})${batchApi ? ', API batch' : ''}`);
const usage = new Usage();
const t0 = Date.now();
const res = await runJsonRequests<{ items: FactcheckItem[] }>(reqs, {
  client: createClient(),
  model,
  effort,
  usage,
  batchApi,
  concurrency: Number(str('concurrency', '4')),
  log: (m) => console.log(m),
  label: 'verifica',
});

const results: Array<FactcheckItem & { word: string; clue: string; level: number; batch: string }> = [];
for (const r of res.values()) {
  for (const it of r.items) {
    const q = byId.get(it.id);
    if (!q) continue;
    results.push({ ...it, word: q.word, clue: q.clue, level: q.difficulty.level, batch: q.batch });
  }
}
const checked = new Set(results.map((r) => r.id));
const missing = chosen.filter((q) => !checked.has(q.id)).length;
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'factcheck.json'), JSON.stringify(results, null, 1));
const flagged = results.filter((r) => r.verdict !== 'ok').sort((a, b) => (a.verdict < b.verdict ? -1 : a.verdict > b.verdict ? 1 : a.category < b.category ? -1 : 1));
writeFileSync(
  join(outDir, 'factcheck-review.csv'),
  toCsv([
    ['verdetto', 'categoria', 'parola', 'definizione', 'motivo', 'correzione proposta', 'livello', 'lotto', 'id'],
    ...flagged.map((r) => [r.verdict, r.category, r.word, r.clue, r.reason, r.fix, r.level, r.batch, r.id]),
  ]),
);

const n = results.length;
const pct = (k: number) => (n ? `${((100 * k) / n).toFixed(1)}%` : '-');
const count = (f: (r: (typeof results)[number]) => boolean) => results.filter(f).length;
const cats = [...new Set(flagged.map((r) => r.category))];
const perQuiz = n ? usage.dollars / n : 0;
const report = [
  `# Verifica fatti (${label})`,
  '',
  `- Quiz controllati: ${n} su ${quizzes.length}${missing ? ` (${missing} senza risposta)` : ''}`,
  `- Errori: ${count((r) => r.verdict === 'errore')} (${pct(count((r) => r.verdict === 'errore'))})`,
  `- Dubbi: ${count((r) => r.verdict === 'dubbio')} (${pct(count((r) => r.verdict === 'dubbio'))})`,
  ...cats.map((c) => `  - ${c}: ${count((r) => r.category === c && r.verdict === 'errore')} errori, ${count((r) => r.category === c && r.verdict === 'dubbio')} dubbi`),
  `- Modello: ${model}, effort ${effort}, ${perRequest} quiz per richiesta${batchApi ? ', API batch (metà prezzo)' : ''}`,
  `- Token: ${usage.input} in, ${usage.cacheRead} da cache, ${usage.cacheWrite} in cache, ${usage.output} out`,
  `- Spesa: $${usage.dollars.toFixed(2)} ($${(perQuiz * 1000).toFixed(2)} ogni 1000 quiz; su tutti i ${quizzes.length} ≈ $${(perQuiz * quizzes.length).toFixed(2)})`,
  `- Durata: ${Math.round((Date.now() - t0) / 1000)} s`,
].join('\n');
writeFileSync(join(outDir, 'report.md'), report + '\n');
console.log(report);
console.log(`File scritti in ${outDir}`);
