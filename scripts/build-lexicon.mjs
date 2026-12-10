// Costruisce il lessico dei candidati: parole italiane comuni (FrequencyWords, CC BY-SA 4.0)
// che il modello Vosk conosce. Output: apps/voice-lab/public/lexicon-it.json
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const FREQ_URL = 'https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/it/it_50k.txt';
const vocabPath = join(root, 'data/vosk-small-it-vocab.txt');
if (!existsSync(vocabPath)) throw new Error('Manca il vocabolario: lancia prima `pnpm model`.');
const vocab = new Set(readFileSync(vocabPath, 'utf8').split('\n'));

const res = await fetch(FREQ_URL);
if (!res.ok) throw new Error(`Download fallito: ${res.status}`);
const lines = (await res.text()).split('\n');
const entries = [];
for (const line of lines) {
  const [word, count] = line.trim().split(' ');
  if (!word || !count) continue;
  if (!/^[a-zàèéìíòóùú]{3,16}$/.test(word)) continue;
  if (!vocab.has(word)) continue;
  entries.push([word, Number(count)]);
}
writeFileSync(join(root, 'apps/voice-lab/public/lexicon-it.json'), JSON.stringify(entries));
console.log(`Lessico: ${entries.length} parole`);
