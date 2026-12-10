// Copia in public/ i file statici che servono alla versione web:
// worker e WASM di Vosk, lessico per i suggerimenti, modello Vosk italiano (se scaricato con `pnpm model`).
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const app = join(dirname(fileURLToPath(import.meta.url)), '..');
const root = join(app, '../..');
const require = createRequire(join(app, 'package.json'));
const vosk = dirname(require.resolve('@lichess-org/vosk-browser/package.json'));
const pub = join(app, 'public');
mkdirSync(join(pub, 'vosk'), { recursive: true });
mkdirSync(join(pub, 'models'), { recursive: true });
copyFileSync(join(vosk, 'dist/vosk.worker.js'), join(pub, 'vosk/vosk.worker.js'));
copyFileSync(join(vosk, 'dist/vosk.wasm'), join(pub, 'vosk/vosk.wasm'));
copyFileSync(join(root, 'packages/lab-data/lexicon-it.json'), join(pub, 'lexicon-it.json'));
copyFileSync(join(root, 'packages/lab-data/near-words-it.json'), join(pub, 'near-words-it.json'));
const model = join(root, 'apps/voice-lab/public/models/vosk-small-it.tar.gz');
if (existsSync(model)) copyFileSync(model, join(pub, 'models/vosk-small-it.tar.gz'));
// Il modello di default si scarica da Hugging Face; la copia locale serve solo con EXPO_PUBLIC_VOSK_MODEL_URL=/models/vosk-small-it.tar.gz.
console.log('public/ pronta');
