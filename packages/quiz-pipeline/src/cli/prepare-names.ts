// Builds the list of famous proper names from Wikidata (CC0) for the quiz generator.
// Usage: pnpm prepare-names [--datasets <dir>]
// Needs network access to query.wikidata.org; query results are cached in data/wikidata/.
// Behind a proxy run with NODE_USE_ENV_PROXY=1.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DATA_DIR, NAMES_PATH, datasetsDir, parseArgs } from '../config';
import { loadZipf } from '../lexicon';
import { buildNames, fetchNameClasses } from '../names';

const args = parseArgs(process.argv.slice(2));
const datasets = datasetsDir(typeof args.datasets === 'string' ? args.datasets : undefined);

const results = await fetchNameClasses(join(DATA_DIR, 'wikidata'), (m) => console.log(m));
const zipf = await loadZipf(join(datasets, 'frequenze/FrequencyWords-it_full.txt'));
const entries = buildNames(results, zipf);
mkdirSync(DATA_DIR, { recursive: true });
writeFileSync(NAMES_PATH, entries.map((e) => JSON.stringify(e)).join('\n') + '\n');
console.log(`Wrote ${entries.length} names to ${NAMES_PATH}`);
