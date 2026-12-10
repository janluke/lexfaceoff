// Quiz dai cruciverba: Claude sceglie, classifica e all'occorrenza ritocca le definizioni esistenti;
// il risolutore verifica l'unicità come per i quiz generati.
import { createHash } from 'node:crypto';
import type Anthropic from '@anthropic-ai/sdk';
import { type Effort, runJsonRequests, Usage } from './claude';
import { checkClue } from './checks';
import { quizDifficulty } from './difficulty';
import { chunk, type Rejected } from './pipeline';
import { LEVEL_GUIDE, SOLVER_SCHEMA, SOLVER_SYSTEM, solverUser, type SolverInput, type SolverItem } from './prompts';
import type { LexiconEntry, Quiz } from './types';
import { judgeSolver, passes, solverPattern } from './verify';

export interface CurateTask {
  entry: LexiconEntry;
  clues: string[];
}

export const CURATE_SYSTEM = `Sei il redattore delle definizioni di LexFaceOff, un gioco a quiz italiano ispirato al "Duello" dei quiz televisivi.
Il giocatore legge una definizione e vede le caselle della parola (una per lettera, accenti ignorati) con la prima lettera scoperta; ogni 2 secondi si scopre un'altra lettera e vince chi dice per primo la parola giusta, a voce. I giocatori sono adulti appassionati di quiz.

Ricevi parole con alcune definizioni prese da cruciverba. Per ogni parola scegli fino a 3 definizioni adatte al gioco, preferendo le più difficili ma leali (livelli 3, 4 e 5), e assegna a ciascuna il livello.

${LEVEL_GUIDE}

Regole:
- Scarta le definizioni che funzionano solo dentro un cruciverba: che rimandano a lettere, abbreviazioni, parti di parola, incroci; che accettano più risposte con lo stesso numero di lettere; che sono sbagliate, datate o legate a cronaca dimenticata.
- Scarta anche i trucchi tipici dei cruciverba: la risposta come nome o cognome di una persona ("Il nome di Girardengo", "Giacomo, il linguista"), le curiosità che solo un enigmista abituale conosce (vecchie rubriche, riviste, personaggi minori), le definizioni troppo generiche che si adattano a molte parole ("Prende parte al processo").
- Difficile deve voler dire ingegnoso, non oscuro: al livello 5 va bene un doppio senso spiazzante o un riferimento colto ma noto, non una curiosità introvabile.
- Puoi ritoccare una definizione cambiando poche parole, solo per renderla corretta e naturale da leggere ad alta voce (togliere puntini di sospensione, sistemare la punteggiatura, accordare genere e numero con la risposta, chiarire un'ambiguità). Non riscriverla da capo. Se la ritocchi, reworded = true.
- La definizione deve concordare con la forma della risposta (genere, numero, infinito) e non deve contenere la parola né parole della stessa famiglia.
- index: la posizione (da 0) della definizione originale nella lista ricevuta.
- Se nessuna definizione va bene, restituisci picks vuoto e spiega in note.`;

export function curateUser(tasks: CurateTask[]): string {
  const items = tasks.map((t) => ({ word: t.entry.word, letters: t.entry.norm.length, pos: t.entry.pos, clues: t.clues }));
  return `Scegli e classifica le definizioni per queste parole. Restituisci un elemento per ogni parola, nello stesso ordine, con "word" identica a quella ricevuta.\n\n${JSON.stringify(items, null, 1)}`;
}

export const CURATE_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          word: { type: 'string' },
          picks: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                index: { type: 'integer' },
                clue: { type: 'string' },
                reworded: { type: 'boolean' },
                level: { type: 'integer' },
              },
              required: ['index', 'clue', 'reworded', 'level'],
              additionalProperties: false,
            },
          },
          note: { type: 'string' },
        },
        required: ['word', 'picks', 'note'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
} as const;

interface CuratedItem {
  word: string;
  picks: Array<{ index: number; clue: string; reworded: boolean; level: number }>;
  note: string;
}

export interface CurateOptions {
  client: Anthropic;
  batch: string;
  model: string;
  effort: Effort;
  solverEffort: Effort;
  /** Livello minimo della definizione (default 3). */
  minLevel: number;
  batchApi: boolean;
  concurrency: number;
  log: (msg: string) => void;
}

export async function runCurate(
  tasks: CurateTask[],
  o: CurateOptions,
): Promise<{ quizzes: Quiz[]; rejected: Rejected[]; usage: { generation: Usage; solver: Usage } }> {
  const genUsage = new Usage();
  const solverUsage = new Usage();
  const run = (effort: Effort, usage: Usage, label: string) => ({
    client: o.client,
    model: o.model,
    effort,
    usage,
    batchApi: o.batchApi,
    concurrency: o.concurrency,
    log: o.log,
    label,
  });

  // 1. Scelta e classificazione, 25 parole per richiesta.
  const groups = chunk(tasks, 25);
  const res = await runJsonRequests<{ items: CuratedItem[] }>(
    groups.map((g, i) => ({ id: `c${i}`, system: CURATE_SYSTEM, user: curateUser(g), schema: CURATE_SCHEMA })),
    run(o.effort, genUsage, 'selezione'),
  );
  const curated = new Map<string, CuratedItem>();
  for (const r of res.values()) for (const it of r.items) curated.set(it.word, it);

  // 2. Controlli e risolutore sulle scelte di livello sufficiente.
  const solverInputs: SolverInput[] = [];
  const picks = new Map<string, { wi: number; clue: string; original: string; reworded: boolean; level: number; issues: string[] }>();
  tasks.forEach((t, wi) => {
    const c = curated.get(t.entry.word);
    if (!c) return;
    const pattern = solverPattern(t.entry.norm, wi + 1);
    c.picks.forEach((p, pi) => {
      if (p.level < o.minLevel) return;
      const id = `${wi}-${pi}`;
      const issues = checkClue(p.clue, t.entry.word);
      picks.set(id, { wi, clue: p.clue, original: t.clues[p.index] ?? p.clue, reworded: p.reworded, level: p.level, issues });
      if (issues.length === 0) solverInputs.push({ id, clue: p.clue, pattern });
    });
  });
  const sres = await runJsonRequests<{ items: SolverItem[] }>(
    chunk(solverInputs, 40).map((g, i) => ({ id: `s${i}`, system: SOLVER_SYSTEM, user: solverUser(g), schema: SOLVER_SCHEMA })),
    run(o.solverEffort, solverUsage, 'verifica'),
  );
  const solved = new Map<string, SolverItem>();
  for (const r of sres.values()) for (const it of r.items) solved.set(it.id, it);

  // 3. Per ogni parola la definizione verificata di livello più alto.
  const quizzes: Quiz[] = [];
  const rejected: Rejected[] = [];
  const now = new Date().toISOString();
  tasks.forEach((t, wi) => {
    const w = t.entry;
    const c = curated.get(w.word);
    if (!c) {
      rejected.push({ word: w.word, reason: 'manca nella risposta', candidates: [] });
      return;
    }
    const pattern = solverPattern(w.norm, wi + 1);
    const cands = [...picks.entries()]
      .filter(([, p]) => p.wi === wi)
      .map(([id, p]) => ({ ...p, verification: judgeSolver(w.word, pattern, solved.get(id), solved.has(id) || p.issues.length ? p.issues : ['non verificata']) }));
    const ok = cands.filter((x) => passes(x.verification)).sort((a, b) => b.level - a.level);
    const best = ok[0];
    if (!best) {
      rejected.push({
        word: w.word,
        reason: c.picks.length === 0 ? `nessuna definizione adatta: ${c.note}` : cands.length === 0 ? 'solo definizioni di livello basso' : 'nessuna definizione verificata',
        candidates: cands.map((x) => ({ clue: x.clue, verification: x.verification })),
      });
      return;
    }
    quizzes.push({
      id: `it-${w.norm}-${createHash('sha1').update(best.clue).digest('hex').slice(0, 6)}`,
      lang: 'it',
      word: w.word,
      norm: w.norm,
      length: w.norm.length,
      pos: w.pos,
      clue: best.clue,
      origin: 'crossword',
      ...(best.reworded && best.clue !== best.original ? { originalClue: best.original } : {}),
      targetLevel: best.level,
      sense: '',
      difficulty: quizDifficulty({
        zipf: w.zipf,
        length: w.norm.length,
        deMauro: w.deMauro,
        clueRating: best.level,
        solvedFirst: best.verification.solvedFirst,
      }),
      zipf: w.zipf,
      deMauro: w.deMauro,
      verification: best.verification,
      sources: w.sources,
      model: o.model,
      batch: o.batch,
      createdAt: now,
    });
  });
  return { quizzes, rejected, usage: { generation: genUsage, solver: solverUsage } };
}
