// Applica ai lotti l'esito di `pnpm factcheck`.
// Uso: pnpm apply-factcheck --from out/factcheck-tutti [--solver-model claude-opus-5-5] [--solver-effort low] [--no-batch-api] [--dry-run]
// - Errori: la definizione viene sostituita con la correzione proposta solo se questa supera le regole
//   automatiche e il risolutore, come in generazione. L'id del quiz resta lo stesso (può essere già salvato
//   in sfide e partite); la definizione vecchia resta in `factcheck.previousClue`.
// - Errori la cui correzione non passa e dubbi: nessuna modifica alla definizione, vanno in da-rivedere.csv.
// Dopo: `pnpm quizzes` dalla radice per rigenerare l'archivio del gioco.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Usage, createClient, type Effort } from '../claude';
import { PACKAGE_DIR, parseArgs } from '../config';
import { parseCsv, toCsv } from '../csv';
import { verifyFixes, type FactcheckItem } from '../factcheck';
import type { Quiz } from '../types';
import { passes } from '../verify';

const args = parseArgs(process.argv.slice(2));
const str = (k: string, d: string) => (typeof args[k] === 'string' ? (args[k] as string) : d);
if (typeof args.from !== 'string') throw new Error('Indica la cartella dei risultati con --from');
const fromDir = resolve(args.from);
const solverModel = str('solver-model', 'claude-opus-5-5');
const solverEffort = str('solver-effort', 'low') as Effort;
const dryRun = args['dry-run'] === true;

const results = JSON.parse(readFileSync(join(fromDir, 'factcheck.json'), 'utf8')) as Array<FactcheckItem & { word: string; clue: string }>;
const flagged = new Map(results.filter((r) => r.verdict !== 'ok').map((r) => [r.id, r]));

const batchesDir = join(PACKAGE_DIR, 'batches');
const files = readdirSync(batchesDir)
  .sort()
  .map((b) => join(batchesDir, b, 'quizzes.json'))
  .filter((f) => existsSync(f));
const lots = files.map((f) => ({ file: f, quizzes: JSON.parse(readFileSync(f, 'utf8')) as Quiz[] }));
const byId = new Map(lots.flatMap((l) => l.quizzes.map((q) => [q.id, q] as const)));

// Solo i quiz ancora con la definizione verificata (se nel frattempo è cambiata, l'esito non vale più).
const current = [...flagged.values()].filter((r) => byId.get(r.id)?.clue === r.clue);
// Un nuovo controllo (es. con più ragionamento) che dà "ok" toglie la segnalazione di un controllo precedente,
// ma non tocca le correzioni già applicate.
let cleared = 0;
for (const r of results) {
  const q = byId.get(r.id);
  if (r.verdict === 'ok' && q?.clue === r.clue && q.factcheck && !q.factcheck.previousClue) {
    delete q.factcheck;
    cleared++;
  }
}
const errors = current.filter((r) => r.verdict === 'errore');
console.log(`${flagged.size} segnalazioni (${errors.length} errori, ${current.length - errors.length} dubbi); verifico le correzioni degli errori`);

const usage = new Usage();
const fixes = dryRun
  ? new Map()
  : await verifyFixes(
      errors.map((r) => ({ id: r.id, word: r.word, fix: r.fix })),
      {
        client: createClient(),
        model: solverModel,
        effort: solverEffort,
        usage,
        batchApi: args['no-batch-api'] !== true,
        concurrency: 4,
        log: (m) => console.log(m),
        label: 'verifica correzioni',
      },
    );

const applied: string[][] = [];
const review: Array<Array<string | number>> = [];
for (const r of current) {
  const q = byId.get(r.id)!;
  const v = fixes.get(r.id);
  if (r.verdict === 'errore' && v && passes(v)) {
    applied.push([r.category, q.word, q.clue, r.fix, r.reason, q.id]);
    q.factcheck = { verdict: 'errore', category: r.category, reason: r.reason, previousClue: q.clue };
    q.clue = r.fix;
    q.verification = v;
  } else {
    const why = r.verdict === 'dubbio' ? 'dubbio' : v ? 'errore, correzione non verificata' : 'errore';
    review.push([why, r.category, q.word, q.clue, r.reason, r.fix, q.difficulty.level, q.batch, q.id]);
    q.factcheck = { verdict: r.verdict === 'dubbio' ? 'dubbio' : 'errore', category: r.category, reason: r.reason, proposedFix: r.fix };
  }
}

writeFileSync(join(fromDir, 'corrette.csv'), toCsv([['categoria', 'parola', 'prima', 'dopo', 'motivo', 'id'], ...applied]));
writeFileSync(
  join(fromDir, 'da-rivedere.csv'),
  toCsv([['tipo', 'categoria', 'parola', 'definizione', 'motivo', 'correzione proposta', 'livello', 'lotto', 'id'], ...review]),
);

if (!dryRun) {
  for (const l of lots) writeFileSync(l.file, JSON.stringify(l.quizzes, null, 1) + '\n');
  // review.csv dei lotti: aggiorna la colonna della definizione (l'id è nella decima colonna).
  const changed = new Map(applied.map((a) => [a[5]!, a[3]!]));
  for (const l of lots) {
    const csvPath = join(l.file, '..', 'review.csv');
    if (!existsSync(csvPath)) continue;
    const rows = parseCsv(readFileSync(csvPath, 'utf8'));
    let n = 0;
    for (const row of rows) {
      const fix = changed.get(row[9] ?? '');
      if (fix) {
        row[3] = fix;
        n++;
      }
    }
    if (n) writeFileSync(csvPath, toCsv(rows));
  }
}

console.log(`Corrette: ${applied.length}; da rivedere: ${review.length}; segnalazioni rientrate: ${cleared}; spesa verifica correzioni $${usage.dollars.toFixed(2)}`);
console.log(`File: ${join(fromDir, 'corrette.csv')}, ${join(fromDir, 'da-rivedere.csv')}${dryRun ? ' (prova, lotti non modificati)' : ''}`);
