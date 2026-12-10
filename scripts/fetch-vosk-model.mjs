// Scarica il modello Vosk small italiano, lo riconfeziona come .tar.gz per vosk-browser
// e salva il suo vocabolario in data/vosk-small-it-vocab.txt.
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import AdmZip from 'adm-zip';
import * as tar from 'tar';
import { extractWordsFromFst } from './fstsyms.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const NAME = 'vosk-model-small-it-0.22';
const URL = `https://alphacephei.com/vosk/models/${NAME}.zip`;
const cache = join(root, '.cache');
const outDir = join(root, 'apps/voice-lab/public/models');
const outFile = join(outDir, 'vosk-small-it.tar.gz');

mkdirSync(cache, { recursive: true });
mkdirSync(outDir, { recursive: true });
const zipPath = join(cache, `${NAME}.zip`);
if (!existsSync(zipPath)) {
  console.log(`Scarico ${URL} ...`);
  const res = await fetch(URL);
  if (!res.ok) throw new Error(`Download fallito: ${res.status}`);
  writeFileSync(zipPath, Buffer.from(await res.arrayBuffer()));
}
const extracted = join(cache, NAME);
rmSync(extracted, { recursive: true, force: true });
new AdmZip(zipPath).extractAllTo(cache, true);

await tar.create({ gzip: true, file: outFile, cwd: cache, portable: true }, [NAME]);
console.log(`Modello pronto: ${outFile}`);

const words = extractWordsFromFst(readFileSync(join(extracted, 'graph/Gr.fst')), 'exp/chain/tdnn/lgraph_red/words.txt');
mkdirSync(join(root, 'data'), { recursive: true });
writeFileSync(join(root, 'data/vosk-small-it-vocab.txt'), words.join('\n'));
console.log(`Vocabolario: ${words.length} parole`);
