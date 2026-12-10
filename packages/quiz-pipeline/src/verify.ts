import { normalizeWord, planReveal, seededRandom } from '@lexfaceoff/game-core';
import type { SolverItem } from './prompts';
import type { Verification } from './types';

/** Quota delle lettere interne scoperte quando il risolutore prova a rispondere. */
export const REVEAL_SHARE = 0.3;

/**
 * Schema mostrato al risolutore: prima lettera e circa il 30% delle lettere interne,
 * nell'ordine in cui le scoprirebbe il gioco. Es. "p _ s _ _ _".
 */
export function solverPattern(norm: string, seed: number): string {
  const plan = planReveal(norm.length, seededRandom(seed));
  const k = Math.round(REVEAL_SHARE * plan.order.length);
  const visible = new Set([0, ...plan.order.slice(0, k)]);
  return [...norm].map((ch, i) => (visible.has(i) ? ch : '_')).join(' ');
}

export function matchesPattern(norm: string, pattern: string): boolean {
  const cells = pattern.split(' ');
  if (cells.length !== norm.length) return false;
  return cells.every((c, i) => c === '_' || c === norm[i]);
}

/**
 * Giudica l'unicità della risposta dalle risposte del risolutore, che vede lo schema con alcune lettere.
 * Le risposte che non rispettano lo schema vengono ignorate. La definizione passa se il risolutore
 * trova la parola e non indica altre parole compatibili come pienamente corrette.
 */
export function judgeSolver(target: string, pattern: string, solver: SolverItem | undefined, ruleIssues: string[]): Verification {
  const norm = normalizeWord(target);
  const answers = (solver?.answers ?? [])
    .map((a) => ({ norm: normalizeWord(a.word), fit: a.fit }))
    .filter((a) => matchesPattern(a.norm, pattern));
  const solved = answers.some((a) => a.norm === norm);
  const solvedFirst = answers[0]?.norm === norm;
  const otherFullAnswers = [...new Set(answers.filter((a) => a.fit === 'piena' && a.norm !== norm).map((a) => a.norm))];
  return { pattern, solved, solvedFirst, otherFullAnswers, ruleIssues };
}

export function passes(v: Verification): boolean {
  return v.ruleIssues.length === 0 && v.solved && v.otherFullAnswers.length === 0;
}
