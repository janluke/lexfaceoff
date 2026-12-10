// Costruisce il lessico candidato: lemmi del Wikizionario e di Wikidata filtrati per forma e frequenza.
// Uso: pnpm prepare-lexicon [--datasets <cartella>] [--min-zipf 2.5]
import { mkdirSync, writeFileSync } from 'node:fs';
import { DATA_DIR, LEXICON_PATH, datasetsDir, parseArgs } from '../config';
import { buildLexicon } from '../lexicon';

const args = parseArgs(process.argv.slice(2));
const datasets = datasetsDir(typeof args.datasets === 'string' ? args.datasets : undefined);
const minZipf = Number(args['min-zipf'] ?? 2.5);

const t0 = Date.now();
const { entries, stats } = await buildLexicon({ datasets, minZipf });
mkdirSync(DATA_DIR, { recursive: true });
writeFileSync(LEXICON_PATH, entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
console.log(stats);
console.log(`Scritte ${entries.length} voci in ${LEXICON_PATH} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
