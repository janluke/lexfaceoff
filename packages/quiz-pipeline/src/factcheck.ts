/**
 * Verifica dei fatti sulle definizioni già generate: cerca fatti sbagliati, relazioni invertite
 * ("la granita si inzuppa nella brioche"), attribuzioni errate, definizioni che non descrivono la parola.
 * Non giudica lo stile né la difficoltà: quelli li controllano la generazione e il risolutore.
 */

import { createHash } from 'node:crypto';
import { normalizeWord } from '@lexfaceoff/game-core';
import { runJsonRequests, type JsonRequest, type RunnerOptions } from './claude';
import { checkClue } from './checks';
import { SOLVER_SCHEMA, SOLVER_SYSTEM, solverUser, type SolverInput, type SolverItem } from './prompts';
import type { Verification } from './types';
import { judgeSolver, solverPattern } from './verify';

export const FACTCHECK_SYSTEM = `Sei il redattore che controlla i fatti nelle definizioni di LexFaceOff, un gioco a quiz italiano in stile televisivo: il giocatore legge una definizione e deve indovinare la parola.
Le definizioni sono volutamente indirette: metafore, doppi sensi e perifrasi sono leciti e non sono errori. Il tuo compito è trovare solo ciò che un esperto o un giocatore attento contesterebbe come SBAGLIATO.

Per ogni quiz ricevi la parola (word), il significato inteso (sense) e la definizione (clue). Controlla:
- fatto_sbagliato: un dato falso o impreciso (storia, geografia, scienza, letteratura, sport, date, numeri, chi ha fatto o detto cosa).
- relazione_invertita: soggetto e oggetto scambiati o ruoli rovesciati (es. "A Catania la si inzuppa con la brioche" → granita: in realtà è la brioche che si inzuppa nella granita).
- attribuzione: citazione, opera o invenzione attribuita alla persona sbagliata, o leggenda presentata come fatto certo.
- non_descrive: la definizione non si adatta alla parola nel significato inteso, o descrive meglio un'altra cosa.
- grammatica: la definizione non concorda con la risposta (genere, numero, forma del verbo) o non è italiano corretto.
- altro: qualsiasi altro errore oggettivo.

verdict:
- "ok": nessun errore oggettivo. È il caso normale: non cercare problemi dove non ci sono, non criticare stile, difficoltà o originalità.
- "errore": sei sicuro che ci sia un errore oggettivo.
- "dubbio": l'affermazione è discutibile, imprecisa o vera solo in parte, e un giocatore esperto potrebbe contestarla.

Per "errore" e "dubbio": category, reason (una frase che spiega l'errore) e fix (una definizione corretta che mantenga l'idea e il livello di difficoltà, da 3 a 12 parole, senza la parola né parole della sua famiglia, senza punto finale). Per "ok": category "nessuno", reason e fix vuoti.
Restituisci un elemento per ogni quiz, con lo stesso id.`;

export interface FactcheckInput {
  id: string;
  word: string;
  sense: string;
  clue: string;
}

export function factcheckUser(items: FactcheckInput[]): string {
  return JSON.stringify(items, null, 1);
}

export const FACTCHECK_CATEGORIES = [
  'nessuno',
  'fatto_sbagliato',
  'relazione_invertita',
  'attribuzione',
  'non_descrive',
  'grammatica',
  'altro',
] as const;

export const FACTCHECK_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          verdict: { type: 'string', enum: ['ok', 'errore', 'dubbio'] },
          category: { type: 'string', enum: [...FACTCHECK_CATEGORIES] },
          reason: { type: 'string' },
          fix: { type: 'string' },
        },
        required: ['id', 'verdict', 'category', 'reason', 'fix'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
} as const;

export interface FactcheckItem {
  id: string;
  verdict: 'ok' | 'errore' | 'dubbio';
  category: (typeof FACTCHECK_CATEGORIES)[number];
  reason: string;
  fix: string;
}

// --- Uso nella pipeline e nella correzione dei lotti ---
export function factcheckRequests(inputs: FactcheckInput[], perRequest = 25): JsonRequest[] {
  const reqs: JsonRequest[] = [];
  for (let i = 0; i < inputs.length; i += perRequest) {
    reqs.push({ id: `fc-${i / perRequest}`, system: FACTCHECK_SYSTEM, user: factcheckUser(inputs.slice(i, i + perRequest)), schema: FACTCHECK_SCHEMA });
  }
  return reqs;
}

/** Verifica dei fatti su un elenco di quiz: esito per id (mancano quelli senza risposta). */
export async function runFactcheck(inputs: FactcheckInput[], o: RunnerOptions, perRequest = 25): Promise<Map<string, FactcheckItem>> {
  const res = await runJsonRequests<{ items: FactcheckItem[] }>(factcheckRequests(inputs, perRequest), o);
  const out = new Map<string, FactcheckItem>();
  const ids = new Set(inputs.map((i) => i.id));
  for (const r of res.values()) for (const it of r.items) if (ids.has(it.id)) out.set(it.id, it);
  return out;
}

export interface FixCandidate {
  id: string;
  word: string;
  fix: string;
}

/** Seme stabile per lo schema del risolutore, ricavato dall'id del quiz. */
export function seedFromId(id: string): number {
  return parseInt(createHash('sha1').update(id).digest('hex').slice(0, 8), 16);
}

/**
 * Le correzioni proposte passano gli stessi controlli della generazione: regole automatiche e risolutore alla cieca.
 * Restituisce la verifica per id; la correzione si può usare solo se `passes(verifica)`.
 */
export async function verifyFixes(cands: FixCandidate[], o: RunnerOptions): Promise<Map<string, Verification>> {
  const out = new Map<string, Verification>();
  const inputs: SolverInput[] = [];
  const meta = new Map<string, { word: string; pattern: string; issues: string[] }>();
  for (const c of cands) {
    const pattern = solverPattern(normalizeWord(c.word), seedFromId(c.id));
    const issues = c.fix.trim() ? checkClue(c.fix, c.word) : ['nessuna correzione proposta'];
    meta.set(c.id, { word: c.word, pattern, issues });
    if (issues.length === 0) inputs.push({ id: c.id, clue: c.fix, pattern });
  }
  const reqs: JsonRequest[] = [];
  for (let i = 0; i < inputs.length; i += 40) {
    reqs.push({ id: `s${i / 40}`, system: SOLVER_SYSTEM, user: solverUser(inputs.slice(i, i + 40)), schema: SOLVER_SCHEMA });
  }
  const res = await runJsonRequests<{ items: SolverItem[] }>(reqs, o);
  const solved = new Map<string, SolverItem>();
  for (const r of res.values()) for (const it of r.items) solved.set(it.id, it);
  for (const [id, m] of meta) {
    const s = solved.get(id);
    const v = judgeSolver(m.word, m.pattern, s, m.issues);
    out.set(id, m.issues.length === 0 && !s ? { ...v, ruleIssues: ['non verificata'] } : v);
  }
  return out;
}
