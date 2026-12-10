// Genera un lotto di quiz con Claude e li verifica.
// Uso: pnpm generate --batch pilot-001 --count 400 [--seed 1] [--model claude-opus-5-5]
//        [--solver-model <come --model>] [--effort low] [--solver-effort low]
//        [--clues 1] [--no-batch-api] [--internal-examples 30] [--datasets <cartella>] [--out <cartella>] [--dry-run]
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient, type Effort } from '../claude';
import { LEXICON_PATH, OUT_DIR, PACKAGE_DIR, datasetsDir, parseArgs } from '../config';
import { toCsv } from '../csv';
import { runPipeline, selectWords } from '../pipeline';
import { generationSystem, generationUser } from '../prompts';
import { HOUSE_EXAMPLES, loadInternalExamples } from '../style';
import type { LexiconEntry, Quiz } from '../types';

const args = parseArgs(process.argv.slice(2));
const str = (k: string, d: string) => (typeof args[k] === 'string' ? (args[k] as string) : d);
const batch = str('batch', `batch-${new Date().toISOString().slice(0, 10)}`);
const count = Number(str('count', '50'));
const seed = Number(str('seed', '1'));
const model = str('model', 'claude-opus-5-5');
const solverModel = str('solver-model', model);
const effort = str('effort', 'low') as Effort;
const solverEffort = str('solver-effort', 'low') as Effort;
const clues = Math.min(2, Math.max(1, Number(str('clues', '1'))));
// API batch per default (metà prezzo); --no-batch-api per le prove veloci.
const batchApi = args['no-batch-api'] !== true;
const outDir = str('out', join(OUT_DIR, batch));

if (!existsSync(LEXICON_PATH)) throw new Error('Lessico mancante: esegui prima `pnpm prepare-lexicon`');
const lexicon = readFileSync(LEXICON_PATH, 'utf8')
  .split('\n')
  .filter(Boolean)
  .map((l) => JSON.parse(l) as LexiconEntry);

// Parole già usate nei lotti salvati in batches/: non si ripetono.
const exclude = new Set<string>();
const batchesDir = join(PACKAGE_DIR, 'batches');
if (existsSync(batchesDir)) {
  for (const d of readdirSync(batchesDir)) {
    const f = join(batchesDir, d, 'quizzes.json');
    if (existsSync(f)) for (const q of JSON.parse(readFileSync(f, 'utf8')) as Quiz[]) exclude.add(q.norm);
  }
}

const words = selectWords(lexicon, count, seed, exclude);
const internalCount = Number(str('internal-examples', '30'));
let internalPath: string | undefined;
try {
  internalPath = join(datasetsDir(typeof args.datasets === 'string' ? args.datasets : undefined), 'huggingface/cruciverb-it__evalita2026/task_1/datasets/train.csv');
} catch {
  internalPath = undefined;
}
const examples = [...HOUSE_EXAMPLES, ...loadInternalExamples(internalPath, internalCount, seed)];

if (args['dry-run']) {
  console.log(generationSystem(examples, clues));
  console.log(generationUser(words.slice(0, 5)));
  console.log(`${words.length} parole scelte, ${examples.length} esempi di stile`);
  process.exit(0);
}

console.log(`Lotto ${batch}: ${words.length} parole, modello ${model} (${effort}), verifica ${solverModel} (${solverEffort}), ${clues} definizioni per parola${batchApi ? ', API batch' : ''}`);
const t0 = Date.now();
const res = await runPipeline(words, {
  client: createClient(),
  batch,
  model,
  solverModel,
  effort,
  solverEffort,
  examples,
  concurrency: Number(str('concurrency', '4')),
  clues,
  batchApi,
  log: (m) => console.log(m),
});

mkdirSync(outDir, { recursive: true });
res.quizzes.sort((a, b) => a.difficulty.score - b.difficulty.score);
writeFileSync(join(outDir, 'quizzes.json'), JSON.stringify(res.quizzes, null, 1) + '\n');
writeFileSync(join(outDir, 'rejected.json'), JSON.stringify(res.rejected, null, 1) + '\n');
writeFileSync(
  join(outDir, 'review.csv'),
  toCsv([
    ['livello', 'parola', 'lettere', 'definizione', 'significato', 'zipf', 'de_mauro', 'prima_risposta_giusta', 'id'],
    ...res.quizzes.map((q) => [q.difficulty.level, q.word, q.length, q.clue, q.sense, q.zipf, q.deMauro, q.verification.solvedFirst, q.id]),
  ]),
);

const g = res.usage.generation;
const s = res.usage.solver;
const levels = [1, 2, 3, 4, 5].map((l) => `${l}: ${res.quizzes.filter((q) => q.difficulty.level === l).length}`).join(', ');
const reasons = new Map<string, number>();
for (const r of res.rejected) {
  const k = r.reason.startsWith('scartata da Claude') ? 'scartata da Claude' : r.reason;
  reasons.set(k, (reasons.get(k) ?? 0) + 1);
}
const report = `# Lotto ${batch}

- Data: ${new Date().toISOString()}
- Parole provate: ${words.length} (seme ${seed})
- Quiz accettati: ${res.quizzes.length} (${Math.round((100 * res.quizzes.length) / Math.max(1, words.length))}%)
- Per livello: ${levels}
- Risolti alla prima risposta dal risolutore alla cieca: ${res.quizzes.filter((q) => q.verification.solvedFirst).length}
- Scartati: ${res.rejected.length} (${[...reasons].map(([k, v]) => `${k}: ${v}`).join('; ')})
- Generazione: ${model}, effort ${effort}; verifica: ${solverModel}, effort ${solverEffort}; ${clues} definizioni per parola${batchApi ? '; API batch (metà prezzo)' : ''}
- Esempi di stile: ${HOUSE_EXAMPLES.length} della casa + ${examples.length - HOUSE_EXAMPLES.length} interni (non salvati)
- Chiamate: ${g.calls} generazione, ${s.calls} verifica
- Token: input ${g.input + s.input}, output ${g.output + s.output}, letti dalla cache ${g.cacheRead + s.cacheRead}
- Spesa stimata: $${(g.dollars + s.dollars).toFixed(2)} (generazione $${g.dollars.toFixed(2)}, verifica $${s.dollars.toFixed(2)})
- Tempo: ${((Date.now() - t0) / 1000).toFixed(0)} s
`;
writeFileSync(join(outDir, 'report.md'), report);
console.log(report);
console.log(`File scritti in ${outDir}`);
