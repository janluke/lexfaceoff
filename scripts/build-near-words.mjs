// Per ogni soluzione dei quiz, trova le parole "quasi uguali" che il modello Vosk conosce
// (stessa radice, desinenza diversa: carrozzeria → carrozziere, carrozzerie, carrozza…).
// Servono come distrattori nella grammatica del riconoscitore: se il giocatore dice una variante
// sbagliata, Vosk la riconosce per quello che è invece di forzarla sulla soluzione.
// Richiede data/vosk-small-it-vocab.txt (`pnpm model`) e packages/quiz-data/quizzes-it.json.
// Output: packages/lab-data/near-words-it.json, { soluzione: "k1suffisso1 k2suffisso2 …" }
// dove ogni voce è kN = lettere in comune con la soluzione + il resto della parola (vedi game-core/near.ts).
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// Lista completa (non la 50k del lessico): molte varianti sono rare ma esistono.
const FREQ_URL = 'https://raw.githubusercontent.com/hermitdave/FrequencyWords/master/content/2018/it/it_full.txt';
/** Occorrenze minime nei sottotitoli: scarta refusi e nomi propri rari del vocabolario Vosk. */
const MIN_COUNT = 10;
/** Distrattori per soluzione. */
const MAX_NEAR = 10;
/** Differenza massima di lunghezza rispetto alla soluzione. */
const MAX_LEN_DIFF = 3;

const vocabPath = join(root, 'data/vosk-small-it-vocab.txt');
if (!existsSync(vocabPath)) throw new Error('Manca il vocabolario: lancia prima `pnpm model`.');
const vocab = new Set(readFileSync(vocabPath, 'utf8').split('\n'));

const res = await fetch(FREQ_URL);
if (!res.ok) throw new Error(`Download fallito: ${res.status}`);
const freq = new Map();
for (const line of (await res.text()).split('\n')) {
  const [word, count] = line.trim().split(' ');
  if (!word || !count || Number(count) < MIN_COUNT) continue;
  if (!/^[a-zàèéìíòóùú]{3,20}$/.test(word) || !vocab.has(word)) continue;
  freq.set(word, Number(count));
}

const lcp = (a, b) => {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i;
};
const lev = (a, b) => {
  const p = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    let d = p[0];
    p[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const t = p[j];
      p[j] = Math.min(p[j] + 1, p[j - 1] + 1, d + (a[i - 1] === b[j - 1] ? 0 : 1));
      d = t;
    }
  }
  return p[b.length];
};

const byPrefix = new Map();
for (const w of freq.keys()) {
  const k = w.slice(0, 3);
  if (!byPrefix.has(k)) byPrefix.set(k, []);
  byPrefix.get(k).push(w);
}

const quizzes = JSON.parse(readFileSync(join(root, 'packages/quiz-data/quizzes-it.json'), 'utf8'));
const answers = [...new Set(quizzes.map((q) => q[1].toLowerCase()))].sort();
const out = {};
for (const a of answers) {
  // Radice comune richiesta: quasi tutta la parola se corta, ~60% se lunga.
  const need = a.length <= 4 ? Math.max(2, a.length - 1) : Math.max(3, Math.ceil(0.6 * a.length));
  const near = (byPrefix.get(a.slice(0, 3)) ?? [])
    .filter((v) => v !== a && lcp(v, a) >= need && Math.abs(v.length - a.length) <= MAX_LEN_DIFF)
    .sort((x, y) => lev(x, a) - lev(y, a) || freq.get(y) - freq.get(x))
    .slice(0, MAX_NEAR);
  if (near.length) out[a] = near.map((v) => `${lcp(v, a)}${v.slice(lcp(v, a))}`).join(' ');
}
writeFileSync(join(root, 'packages/lab-data/near-words-it.json'), JSON.stringify(out));
console.log(`Distrattori per ${Object.keys(out).length}/${answers.length} soluzioni`);
