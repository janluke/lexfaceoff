import { createHash } from 'node:crypto';
import type Anthropic from '@anthropic-ai/sdk';
import { type Effort, runJsonRequests, Usage } from './claude';
import { checkClue } from './checks';
import { lexicalDifficulty, levelFromScore, quizDifficulty } from './difficulty';
import {
  GENERATION_SCHEMA,
  SOLVER_SCHEMA,
  SOLVER_SYSTEM,
  generationSystem,
  generationUser,
  solverUser,
  type GeneratedItem,
  type WordTask,
  type SolverInput,
  type SolverItem,
} from './prompts';
import { mulberry32, shuffle } from './random';
import type { StyleExample } from './style';
import type { LexiconEntry, Quiz, Verification } from './types';
import { judgeSolver, passes, solverPattern } from './verify';
import { runFactcheck, verifyFixes } from './factcheck';

export function lexicalLevel(e: LexiconEntry): number {
  return levelFromScore(lexicalDifficulty(e.zipf, e.norm.length, e.deMauro));
}

/**
 * Sceglie le parole del lotto e assegna a ciascuna il livello richiesto per la definizione (target 1–5),
 * cercando lo stesso numero di parole per livello.
 * Per il target t vanno bene parole di difficoltà lessicale t-1, t o t+1 (prima quelle di livello t):
 * la difficoltà la fa soprattutto la definizione. I target bassi scelgono per primi, perché le parole
 * facili sono poche. Se una quota non si riempie, le parole avanzate prendono come target il proprio livello lessicale.
 */
export function selectWords(
  lexicon: LexiconEntry[],
  count: number,
  seed: number,
  exclude: Set<string>,
  levels: number[] = [1, 2, 3, 4, 5],
  spread = false,
): WordTask[] {
  const rnd = mulberry32(seed);
  if (spread) {
    // Target levels assigned in turn, regardless of lexical level: used when the remaining words are all
    // rare or all proper names, so the batch does not pile up on the hardest levels.
    const pool = shuffle(
      lexicon.filter((e) => !exclude.has(e.norm)),
      rnd,
    ).slice(0, count);
    return pool.map((entry, i) => ({ entry, target: levels[i % levels.length]! }));
  }
  const byLevel = new Map<number, LexiconEntry[]>();
  for (const e of shuffle(lexicon, rnd)) {
    if (exclude.has(e.norm)) continue;
    const lvl = lexicalLevel(e);
    (byLevel.get(lvl) ?? byLevel.set(lvl, []).get(lvl)!).push(e);
  }
  const next = new Map<number, number>();
  const take = (lvl: number): LexiconEntry | undefined => {
    const pool = byLevel.get(lvl) ?? [];
    const i = next.get(lvl) ?? 0;
    if (i >= pool.length) return undefined;
    next.set(lvl, i + 1);
    return pool[i];
  };
  const per = Math.ceil(count / levels.length);
  const out: WordTask[] = [];
  for (const target of [...levels].sort((a, b) => a - b)) {
    for (let n = 0; n < per && out.length < count; n++) {
      // Due parole su tre dal livello t, la terza dai livelli vicini.
      const order = n % 3 === 2 ? [target - 1, target + 1, target] : [target, target - 1, target + 1];
      let e: LexiconEntry | undefined;
      for (const l of order) if ((e = take(l))) break;
      if (!e) break;
      out.push({ entry: e, target });
    }
  }
  // Quote non piene (mancano parole facili): il resto con il proprio livello lessicale.
  for (const lvl of levels) {
    for (let e = take(lvl); e && out.length < count; e = take(lvl)) out.push({ entry: e, target: lvl });
  }
  return shuffle(out, rnd);
}

/**
 * Second clues: picks words that already have exactly one quiz in the saved batches, so each gets a new,
 * different clue. Commoner words first (a second clue is most useful where players meet the word often);
 * target levels are assigned in turn from `levels`.
 */
export function selectSecondClues(
  lexicon: LexiconEntry[],
  existing: Quiz[],
  count: number,
  seed: number,
  exclude: Set<string>,
  levels: number[],
): WordTask[] {
  const byNorm = new Map<string, Quiz[]>();
  for (const q of existing) (byNorm.get(q.norm) ?? byNorm.set(q.norm, []).get(q.norm)!).push(q);
  const candidates = lexicon.filter((e) => {
    const qs = byNorm.get(e.norm);
    // Skip words whose clue is still awaiting Jan's review after the fact check.
    return qs?.length === 1 && !qs[0]!.factcheck && !exclude.has(e.norm);
  });
  candidates.sort((a, b) => b.zipf - a.zipf || a.norm.localeCompare(b.norm));
  const rnd = mulberry32(seed);
  return shuffle(candidates.slice(0, count), rnd).map((entry, i) => ({
    entry,
    target: levels[i % levels.length]!,
    existing: byNorm.get(entry.norm)!.map((q) => q.clue),
  }));
}

function chunk<T>(a: T[], n: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < a.length; i += n) out.push(a.slice(i, i + n));
  return out;
}

export interface PipelineOptions {
  client: Anthropic;
  batch: string;
  model: string;
  solverModel: string;
  effort: Effort;
  solverEffort: Effort;
  examples: StyleExample[];
  concurrency: number;
  /** Definizioni scritte e verificate per parola (1 o 2). */
  clues: number;
  /** Usa l'API Message Batches (metà prezzo). */
  batchApi: boolean;
  /** Verifica dei fatti sui quiz accettati (default sì). */
  factcheck?: boolean;
  /** Reasoning effort of the fact check (default: same as generation). */
  factcheckEffort?: Effort;
  log: (msg: string) => void;
}

export interface Rejected {
  word: string;
  reason: string;
  candidates: Array<{ clue: string; verification?: Verification }>;
  alternatives?: string[];
}

export interface PipelineResult {
  quizzes: Quiz[];
  rejected: Rejected[];
  usage: { generation: Usage; solver: Usage; factcheck: Usage };
}

export async function runPipeline(tasks: WordTask[], o: PipelineOptions): Promise<PipelineResult> {
  const genUsage = new Usage();
  const solverUsage = new Usage();
  const factUsage = new Usage();
  const system = generationSystem(o.examples, o.clues);
  const runner = (model: string, effort: Effort, usage: Usage, label: string) => ({
    client: o.client,
    model,
    effort,
    usage,
    batchApi: o.batchApi,
    concurrency: o.concurrency,
    log: o.log,
    label,
  });

  // 1. Generazione: gruppi di 20 parole per richiesta.
  const words = tasks.map((t) => t.entry);
  const groups = chunk(tasks, 20);
  const genRes = await runJsonRequests<{ items: GeneratedItem[] }>(
    groups.map((g, i) => ({ id: `g${i}`, system, user: generationUser(g), schema: GENERATION_SCHEMA })),
    runner(o.model, o.effort, genUsage, 'generazione'),
  );
  const generated = new Map<string, GeneratedItem>();
  const failedWords: string[] = [];
  groups.forEach((g, i) => {
    const r = genRes.get(`g${i}`);
    if (!r) failedWords.push(...g.map((t) => t.entry.word));
    else for (const it of r.items) generated.set(it.word, it);
  });

  // 2. Controlli automatici e risolutore alla cieca.
  const solverInputs: SolverInput[] = [];
  const ruleIssues = new Map<string, string[]>();
  const patterns = new Map<number, string>();
  words.forEach((w, wi) => {
    const g = generated.get(w.word);
    if (!g || g.skip) return;
    const pattern = solverPattern(w.norm, wi + 1);
    patterns.set(wi, pattern);
    g.clues.slice(0, o.clues).forEach((clue, ci) => {
      const id = `${wi}-${ci}`;
      const issues = checkClue(clue, w.word);
      const prev = tasks[wi]!.existing ?? [];
      if (prev.some((p) => p.trim().toLowerCase() === clue.trim().toLowerCase())) issues.push('uguale a una definizione esistente');
      ruleIssues.set(id, issues);
      if (issues.length === 0) solverInputs.push({ id, clue, pattern });
    });
  });
  const sgroups = chunk(solverInputs, 40);
  const solverRes = await runJsonRequests<{ items: SolverItem[] }>(
    sgroups.map((g, i) => ({ id: `s${i}`, system: SOLVER_SYSTEM, user: solverUser(g), schema: SOLVER_SCHEMA })),
    runner(o.solverModel, o.solverEffort, solverUsage, 'verifica'),
  );
  const solved = new Map<string, SolverItem>();
  for (const r of solverRes.values()) for (const it of r.items) solved.set(it.id, it);

  // 3. Scelta della definizione migliore per parola.
  const quizzes: Quiz[] = [];
  const rejected: Rejected[] = [];
  const now = new Date().toISOString();
  words.forEach((w, wi) => {
    const g = generated.get(w.word);
    if (!g) {
      rejected.push({ word: w.word, reason: failedWords.includes(w.word) ? 'errore di generazione' : 'manca nella risposta', candidates: [] });
      return;
    }
    if (g.skip) {
      rejected.push({ word: w.word, reason: `scartata da Claude: ${g.skipReason}`, candidates: [] });
      return;
    }
    const cands = g.clues.slice(0, o.clues).map((clue, ci) => {
      const id = `${wi}-${ci}`;
      const issues = ruleIssues.get(id) ?? [];
      const s = solved.get(id);
      const pattern = patterns.get(wi) ?? '';
      const verification =
        issues.length === 0 && !s ? { ...judgeSolver(w.word, pattern, s, issues), ruleIssues: ['non verificata'] } : judgeSolver(w.word, pattern, s, issues);
      return { clue, verification };
    });
    const ok = cands.filter((c) => passes(c.verification));
    const best = ok.find((c) => c.verification.solvedFirst) ?? ok[0];
    if (!best) {
      rejected.push({ word: w.word, reason: 'nessuna definizione verificata', candidates: cands, alternatives: g.alternatives });
      return;
    }
    const clueRating = Math.min(5, Math.max(1, Math.round(g.difficulty)));
    quizzes.push({
      id: `it-${w.norm}-${createHash('sha1').update(best.clue).digest('hex').slice(0, 6)}`,
      lang: 'it',
      word: w.word,
      norm: w.norm,
      length: w.norm.length,
      pos: w.pos,
      clue: best.clue,
      targetLevel: tasks[wi]!.target,
      sense: g.sense,
      difficulty: quizDifficulty({
        zipf: w.zipf,
        length: w.norm.length,
        deMauro: w.deMauro,
        clueRating,
        solvedFirst: best.verification.solvedFirst,
      }),
      zipf: w.zipf,
      deMauro: w.deMauro,
      verification: best.verification,
      sources: w.sources,
      ...(w.referent ? { referent: w.referent } : {}),
      model: o.model,
      batch: o.batch,
      createdAt: now,
    });
  });
  if (o.factcheck !== false && quizzes.length > 0) {
    await applyFactcheck(
      quizzes,
      rejected,
      runner(o.model, o.factcheckEffort ?? o.effort, factUsage, 'fatti'),
      runner(o.solverModel, o.solverEffort, solverUsage, 'verifica correzioni'),
    );
  }
  return { quizzes, rejected, usage: { generation: genUsage, solver: solverUsage, factcheck: factUsage } };
}

/**
 * 4. Verifica dei fatti sui quiz accettati. Un errore si corregge con la definizione proposta solo se questa
 * supera regole e risolutore; altrimenti il quiz va tra gli scartati. I dubbi restano, annotati per la revisione.
 */
async function applyFactcheck(
  quizzes: Quiz[],
  rejected: Rejected[],
  factRunner: Parameters<typeof runFactcheck>[1],
  solverRunner: Parameters<typeof verifyFixes>[1],
): Promise<void> {
  const facts = await runFactcheck(
    quizzes.map((q) => ({ id: q.id, word: q.word, sense: q.sense, clue: q.clue })),
    factRunner,
    // With more reasoning, fewer quizzes per request (as in the medium recheck of 2026-12-11).
    factRunner.effort === 'low' ? 25 : 5,
  );
  const errors = quizzes.filter((q) => facts.get(q.id)?.verdict === 'errore');
  const fixes = await verifyFixes(
    errors.map((q) => ({ id: q.id, word: q.word, fix: facts.get(q.id)!.fix })),
    solverRunner,
  );
  for (let i = quizzes.length - 1; i >= 0; i--) {
    const q = quizzes[i]!;
    const f = facts.get(q.id);
    if (!f || f.verdict === 'ok') continue;
    if (f.verdict === 'dubbio') {
      q.factcheck = { verdict: 'dubbio', category: f.category, reason: f.reason, proposedFix: f.fix };
      continue;
    }
    const v = fixes.get(q.id);
    if (v && passes(v)) {
      q.factcheck = { verdict: 'errore', category: f.category, reason: f.reason, previousClue: q.clue };
      q.clue = f.fix;
      q.id = `it-${q.norm}-${createHash('sha1').update(f.fix).digest('hex').slice(0, 6)}`;
      q.verification = v;
    } else {
      quizzes.splice(i, 1);
      rejected.push({
        word: q.word,
        reason: `fatto sbagliato: ${f.reason}`,
        candidates: [{ clue: q.clue, verification: q.verification }, ...(f.fix ? [{ clue: f.fix, verification: v }] : [])],
      });
    }
  }
}
