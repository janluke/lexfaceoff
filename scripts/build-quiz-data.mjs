// Raccoglie i quiz accettati dai lotti della pipeline in un archivio compatto per l'app e il server.
// Uso: node scripts/build-quiz-data.mjs [lotto ...]  (default: tutti i lotti in packages/quiz-pipeline/batches)
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const batchesDir = join(root, 'packages/quiz-pipeline/batches');
const batches = process.argv.slice(2).length ? process.argv.slice(2) : readdirSync(batchesDir);
const byId = new Map();
for (const b of batches) {
  const f = join(batchesDir, b, 'quizzes.json');
  if (!existsSync(f)) continue;
  for (const q of JSON.parse(readFileSync(f, 'utf8'))) {
    if (q.lang !== 'it') continue;
    byId.set(q.id, [q.id, q.word, q.clue, q.difficulty.level]);
  }
}
const rows = [...byId.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
writeFileSync(join(root, 'packages/quiz-data/quizzes-it.json'), JSON.stringify(rows));
console.log(`${rows.length} quiz da ${batches.join(', ')}`);
