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

export function lexicalLevel(e: LexiconEntry): number {
  return levelFromScore(lexicalDifficulty(e.zipf, e.norm.length, e.deMauro));
}

/**
 * Sceglie le parole del lotto: lo stesso numero per ogni livello richiesto (target 1–5).
 * Per il target t si usano parole di livello lessicale t o t-1: la definizione fa il resto.
 */
export function selectWords(
  lexicon: LexiconEntry[],
  count: number,
  seed: number,
  exclude: Set<string>,
  levels: number[] = [1, 2, 3, 4, 5],
): WordTask[] {
  const rnd = mulberry32(seed);
  const byLevel = new Map<number, LexiconEntry[]>();
  for (const e of shuffle(lexicon, rnd)) {
    if (exclude.has(e.norm)) continue;
    const lvl = lexicalLevel(e);
    (byLevel.get(lvl) ?? byLevel.set(lvl, []).get(lvl)!).push(e);
  }
  const per = Math.ceil(count / levels.length);
  const seen = new Set<string>();
  const out: WordTask[] = [];
  for (const target of [...levels].sort((a, b) => b - a)) {
    const pools = [byLevel.get(target) ?? [], byLevel.get(target - 1) ?? []];
    let n = 0;
    for (let i = 0; n < per && out.length < count; i++) {
      // Alterna: due parole del livello t, una del livello t-1.
      const pool = target > 1 && i % 3 === 2 ? pools[1]! : pools[0]!;
      const e = pool.find((x) => !seen.has(x.norm)) ?? [...pools[0]!, ...pools[1]!].find((x) => !seen.has(x.norm));
      if (!e) break;
      seen.add(e.norm);
      out.push({ entry: e, target });
      n++;
    }
  }
  return shuffle(out, rnd);
}

export function chunk<T>(a: T[], n: number): T[][] {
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
  usage: { generation: Usage; solver: Usage };
}

export async function runPipeline(tasks: WordTask[], o: PipelineOptions): Promise<PipelineResult> {
  const genUsage = new Usage();
  const solverUsage = new Usage();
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
      origin: 'claude',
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
      model: o.model,
      batch: o.batch,
      createdAt: now,
    });
  });
  return { quizzes, rejected, usage: { generation: genUsage, solver: solverUsage } };
}
