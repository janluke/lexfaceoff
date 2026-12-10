// Quiz dalle definizioni dei cruciverba (EVALITA/ITA_CW): Claude sceglie, classifica e ritocca, poi verifica.
// I risultati vanno nei file di progetto, non nella repo pubblica.
// Uso: pnpm curate --batch cruciverba-001 --count 200 [--seed 1] [--min-level 3] [--max-clues 12]
//        [--model claude-opus-5-5] [--effort low] [--solver-effort low] [--no-batch-api] [--out <cartella>]
import { join } from 'node:path';
import { createClient, type Effort } from '../claude';
import { LEXICON_PATH, PACKAGE_DIR, datasetsDir, parseArgs } from '../config';
import { loadCrosswordClues, sampleClues } from '../crossword';
import { runCurate, type CurateTask } from '../curate';
import { readLexicon, usedWords, writeBatch } from '../output';
import { mulberry32, shuffle } from '../random';

const PROJECT_QUIZ_DIR = '/mnt/project-files/quiz/batches';

const args = parseArgs(process.argv.slice(2));
const str = (k: string, d: string) => (typeof args[k] === 'string' ? (args[k] as string) : d);
const batch = str('batch', `cruciverba-${new Date().toISOString().slice(0, 10)}`);
const count = Number(str('count', '100'));
const seed = Number(str('seed', '1'));
const model = str('model', 'claude-opus-5-5');
const effort = str('effort', 'low') as Effort;
const solverEffort = str('solver-effort', 'low') as Effort;
const minLevel = Number(str('min-level', '3'));
const maxClues = Number(str('max-clues', '12'));
const minClues = Number(str('min-clues', '3'));
const batchApi = args['no-batch-api'] !== true;
const outDir = str('out', join(PROJECT_QUIZ_DIR, batch));

const lexicon = readLexicon(LEXICON_PATH);
const byNorm = new Map(lexicon.map((e) => [e.norm, e]));
const clues = loadCrosswordClues(datasetsDir(typeof args.datasets === 'string' ? args.datasets : undefined), byNorm);
const exclude = usedWords([join(PACKAGE_DIR, 'batches'), PROJECT_QUIZ_DIR]);
const candidates = [...clues.entries()].filter(([w, c]) => c.length >= minClues && !exclude.has(w));
const tasks: CurateTask[] = shuffle(candidates, mulberry32(seed))
  .slice(0, count)
  .map(([w, c], i) => ({ entry: byNorm.get(w)!, clues: sampleClues(c, maxClues, seed + i) }));
console.log(`Lotto ${batch}: ${tasks.length} parole (su ${candidates.length} con almeno ${minClues} definizioni), livello minimo ${minLevel}`);

const t0 = Date.now();
const res = await runCurate(tasks, {
  client: createClient(),
  batch,
  model,
  effort,
  solverEffort,
  minLevel,
  batchApi,
  concurrency: Number(str('concurrency', '4')),
  log: (m) => console.log(m),
});
const report = writeBatch({
  outDir,
  batch,
  ...res,
  tried: tasks.length,
  startedAt: t0,
  details: [
    `Origine: definizioni dei cruciverba EVALITA 2026 / ITA_CW (CC BY-NC), scelte e ritoccate da Claude; livello minimo ${minLevel} (seme ${seed})`,
    `Modelli: ${model} effort ${effort}; verifica effort ${solverEffort}${batchApi ? '; API batch (metà prezzo)' : ''}`,
    `Ritoccate: ${res.quizzes.filter((q) => q.originalClue).length}`,
  ],
});
console.log(report);
console.log(`File scritti in ${outDir}`);
