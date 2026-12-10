import { createHash } from 'node:crypto';
import type Anthropic from '@anthropic-ai/sdk';
import { callJson, type Effort, Usage } from './claude';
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
  type SolverInput,
  type SolverItem,
} from './prompts';
import { mulberry32, shuffle } from './random';
import type { StyleExample } from './style';
import type { LexiconEntry, Quiz, Verification } from './types';
import { judgeSolver, passes } from './verify';

/** Sceglie le parole del lotto, lo stesso numero per ogni livello di difficoltà lessicale. */
export function selectWords(lexicon: LexiconEntry[], count: number, seed: number, exclude: Set<string>): LexiconEntry[] {
  const rnd = mulberry32(seed);
  const byLevel = new Map<number, LexiconEntry[]>();
  for (const e of lexicon) {
    if (exclude.has(e.norm)) continue;
    const lvl = levelFromScore(lexicalDifficulty(e.zipf, e.norm.length, e.deMauro));
    (byLevel.get(lvl) ?? byLevel.set(lvl, []).get(lvl)!).push(e);
  }
  const levels = [1, 2, 3, 4, 5];
  const per = Math.ceil(count / levels.length);
  const seen = new Set<string>();
  const out: LexiconEntry[] = [];
  for (const lvl of levels) {
    for (const e of shuffle(byLevel.get(lvl) ?? [], rnd)) {
      if (out.length >= count || seen.has(e.norm)) continue;
      if (out.filter((x) => levelFromScore(lexicalDifficulty(x.zipf, x.norm.length, x.deMauro)) === lvl).length >= per) break;
      seen.add(e.norm);
      out.push(e);
    }
  }
  return shuffle(out, rnd);
}

async function pool<T, R>(items: T[], limit: number, fn: (item: T, i: number) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!, i);
    }
  });
  await Promise.all(workers);
  return out;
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

export async function runPipeline(words: LexiconEntry[], o: PipelineOptions): Promise<PipelineResult> {
  const genUsage = new Usage();
  const solverUsage = new Usage();
  const system = generationSystem(o.examples);

  // 1. Generazione: due definizioni per parola, a gruppi di 20 parole.
  const groups = chunk(words, 20);
  let done = 0;
  const generated = new Map<string, GeneratedItem>();
  const failedWords: string[] = [];
  await pool(groups, o.concurrency, async (g) => {
    try {
      const res = await callJson<{ items: GeneratedItem[] }>({
        client: o.client,
        model: o.model,
        effort: o.effort,
        system,
        user: generationUser(g),
        schema: GENERATION_SCHEMA,
        usage: genUsage,
      });
      for (const it of res.items) generated.set(it.word, it);
    } catch (err) {
      o.log(`  gruppo fallito: ${(err as Error).message}`);
      failedWords.push(...g.map((w) => w.word));
    }
    done += g.length;
    o.log(`  generazione ${done}/${words.length} (spesa ~$${genUsage.dollars.toFixed(2)})`);
  });

  // 2. Controlli automatici e risolutore alla cieca.
  const solverInputs: SolverInput[] = [];
  const ruleIssues = new Map<string, string[]>();
  words.forEach((w, wi) => {
    const g = generated.get(w.word);
    if (!g || g.skip) return;
    g.clues.slice(0, 3).forEach((clue, ci) => {
      const id = `${wi}-${ci}`;
      const issues = checkClue(clue, w.word);
      ruleIssues.set(id, issues);
      if (issues.length === 0) solverInputs.push({ id, clue, letters: w.norm.length });
    });
  });
  const solved = new Map<string, SolverItem>();
  const sgroups = chunk(solverInputs, 40);
  done = 0;
  await pool(sgroups, o.concurrency, async (g) => {
    try {
      const res = await callJson<{ items: SolverItem[] }>({
        client: o.client,
        model: o.solverModel,
        effort: o.solverEffort,
        system: SOLVER_SYSTEM,
        user: solverUser(g),
        schema: SOLVER_SCHEMA,
        usage: solverUsage,
      });
      for (const it of res.items) solved.set(it.id, it);
    } catch (err) {
      o.log(`  verifica fallita: ${(err as Error).message}`);
    }
    done += g.length;
    o.log(`  verifica ${done}/${solverInputs.length} (spesa ~$${solverUsage.dollars.toFixed(2)})`);
  });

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
    const cands = g.clues.slice(0, 3).map((clue, ci) => {
      const id = `${wi}-${ci}`;
      const issues = ruleIssues.get(id) ?? [];
      const s = solved.get(id);
      const verification = issues.length === 0 && !s ? { ...judgeSolver(w.word, s, issues), ruleIssues: ['non verificata'] } : judgeSolver(w.word, s, issues);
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
