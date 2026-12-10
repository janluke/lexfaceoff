import { normalizeWord } from '@lexfaceoff/game-core';
import type { SolverItem } from './prompts';
import type { Verification } from './types';

/**
 * Giudica l'unicità della risposta dalle risposte del risolutore alla cieca.
 * La definizione passa se il risolutore trova la parola e non indica altre parole
 * della stessa lunghezza come pienamente corrette.
 */
export function judgeSolver(target: string, solver: SolverItem | undefined, ruleIssues: string[]): Verification {
  const norm = normalizeWord(target);
  const answers = (solver?.answers ?? []).map((a) => ({ norm: normalizeWord(a.word), fit: a.fit }));
  const solved = answers.some((a) => a.norm === norm);
  const solvedFirst = answers[0]?.norm === norm;
  const otherFullAnswers = [
    ...new Set(answers.filter((a) => a.fit === 'piena' && a.norm !== norm && a.norm.length === norm.length).map((a) => a.norm)),
  ];
  return { solved, solvedFirst, otherFullAnswers, ruleIssues };
}

export function passes(v: Verification): boolean {
  return v.ruleIssues.length === 0 && v.solved && v.otherFullAnswers.length === 0;
}
