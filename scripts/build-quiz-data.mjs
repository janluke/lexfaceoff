// Raccoglie i quiz accettati dai lotti della pipeline in un archivio compatto per l'app e il server.
// Uso: node scripts/build-quiz-data.mjs [lotto ...]  (default: tutti i lotti in packages/quiz-pipeline/batches)
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// Answers the Vosk model can't recognize are left out: the small Italian model only outputs
// words from its own lexicon (data/vosk-small-it-vocab.txt, from `pnpm model`).
const vocabPath = join(root, 'data/vosk-small-it-vocab.txt');
if (!existsSync(vocabPath)) throw new Error('Missing Vosk vocabulary: run `pnpm model` first.');
const vocab = new Set(readFileSync(vocabPath, 'utf8').split('\n'));
let dropped = 0;
const batchesDir = join(root, 'packages/quiz-pipeline/batches');
const batches = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(batchesDir);
const byId = new Map();
for (const b of batches) {
  const f = join(batchesDir, b, 'quizzes.json');
  if (!existsSync(f)) continue;
  for (const q of JSON.parse(readFileSync(f, 'utf8'))) {
    if (q.lang !== 'it') continue;
    if (!vocab.has(q.word.toLowerCase())) { dropped++; continue; }
    byId.set(q.id, [q.id, q.word, q.clue, q.difficulty.level]);
  }
}
const rows = [...byId.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
writeFileSync(join(root, 'packages/quiz-data/quizzes-it.json'), JSON.stringify(rows));
console.log(`${rows.length} quiz da ${batches.join(', ')} (${dropped} esclusi: soluzione fuori dal vocabolario Vosk)`);
