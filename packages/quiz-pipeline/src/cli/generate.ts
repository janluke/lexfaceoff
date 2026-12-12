// Genera un lotto di quiz con Claude e li verifica.
// Uso: pnpm generate --batch lotto-003 --count 400 [--seed 1] [--model claude-opus-5-5]
//        [--solver-model <come --model>] [--effort low] [--solver-effort low] [--factcheck-effort medium] [--levels 1,2,3,4,5]
//        [--clues 1] [--lexicon <file.jsonl>] [--spread] [--second-clue] [--vosk-vocab <file>] [--no-batch-api] [--no-factcheck] [--internal-examples 30] [--datasets <cartella>] [--out <cartella>] [--dry-run]
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createClient, type Effort } from '../claude';
import { LEXICON_PATH, OUT_DIR, PACKAGE_DIR, datasetsDir, parseArgs } from '../config';
import { readLexicon, savedQuizzes, usedWords, writeBatch } from '../output';
import { runPipeline, selectSecondClues, selectWords } from '../pipeline';
import { generationSystem, generationUser } from '../prompts';
import { HOUSE_EXAMPLES, loadInternalExamples } from '../style';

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
const levels = str('levels', '1,2,3,4,5').split(',').map(Number);
// API batch per default (metà prezzo); --no-batch-api per le prove veloci.
const batchApi = args['no-batch-api'] !== true;
const outDir = str('out', join(OUT_DIR, batch));

const lexicon = readLexicon(str('lexicon', LEXICON_PATH));
const secondClue = args['second-clue'] === true;
// New words skip every word already tried; second clues start from the words already in the game.
const exclude = secondClue ? new Set<string>() : usedWords([join(PACKAGE_DIR, 'batches')]);
// The game drops answers the offline voice model can't recognize (scripts/build-quiz-data.mjs):
// skip them here so we don't pay for quizzes that would be thrown away.
const vocabPath = str('vosk-vocab', join(PACKAGE_DIR, '../../data/vosk-small-it-vocab.txt'));
if (existsSync(vocabPath)) {
  const vocab = new Set(readFileSync(vocabPath, 'utf8').split('\n'));
  for (const e of lexicon) if (!vocab.has(e.word.toLowerCase())) exclude.add(e.norm);
} else console.warn(`Vosk vocabulary not found (${vocabPath}): run \`pnpm model\` to skip unrecognizable words`);
const words = secondClue
  ? selectSecondClues(lexicon, savedQuizzes(join(PACKAGE_DIR, 'batches')), count, seed, exclude, levels)
  : selectWords(lexicon, count, seed, exclude, levels, args.spread === true);

let datasets: string | undefined;
try {
  datasets = datasetsDir(typeof args.datasets === 'string' ? args.datasets : undefined);
} catch {
  datasets = undefined;
}
const internalPath = datasets && join(datasets, 'huggingface/cruciverb-it__evalita2026/task_1/datasets/train.csv');
const examples = [...HOUSE_EXAMPLES, ...loadInternalExamples(internalPath, Number(str('internal-examples', '30')), seed)];

if (args['dry-run']) {
  console.log(generationSystem(examples, clues));
  console.log(generationUser(words.slice(0, 5)));
  console.log(`${words.length} parole scelte, ${examples.length} esempi di stile`);
  process.exit(0);
}

console.log(`Lotto ${batch}: ${words.length} parole, modello ${model} (${effort}), verifica ${solverModel} (${solverEffort}), livelli ${levels.join(',')}${batchApi ? ', API batch' : ''}`);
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
  factcheck: args['no-factcheck'] !== true,
  // Jan 2026-12-12: the fact check runs with medium reasoning (low lets too many errors through).
  factcheckEffort: str('factcheck-effort', 'medium') as Effort,
  log: (m) => console.log(m),
});

const report = writeBatch({
  outDir,
  batch,
  ...res,
  tried: words.length,
  startedAt: t0,
  details: [
    `Origine: ${secondClue ? 'seconde definizioni per parole già nel gioco, ' : ''}definizioni scritte da Claude, livelli richiesti ${levels.join(', ')} (seme ${seed})`,
    `Modelli: ${model} effort ${effort}; verifica ${solverModel} effort ${solverEffort}; fatti effort ${str('factcheck-effort', 'medium')}; ${clues} definizioni per parola${batchApi ? '; API batch (metà prezzo)' : ''}`,
    `Esempi di stile: ${HOUSE_EXAMPLES.length} della casa + ${examples.length - HOUSE_EXAMPLES.length} interni (non salvati)`,
  ],
});
console.log(report);
console.log(`File scritti in ${outDir}`);
