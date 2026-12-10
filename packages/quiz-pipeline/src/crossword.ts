import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeWord } from '@lexfaceoff/game-core';
import { checkClue } from './checks';
import { parseCsv } from './csv';
import { mulberry32, shuffle } from './random';
import type { LexiconEntry } from './types';

/** File EVALITA 2026 (derivati da ITA_CW): definizione, risposta, lunghezza. */
const EVALITA_FILES = ['train.csv', 'val.csv', 'test_gold.csv'];

/** Convenzioni da cruciverba che nel gioco non funzionano. */
const CROSSWORD_ONLY =
  /\b(sigla|abbr\w*|iniziali?|prefisso|suffisso|desinenza|plurale|singolare|due vocali|in breve|lo dice chi|si scrive|in sigla|nel mezzo|in parte|met[aà])\b|\(|\)|\[|\]|\?$|!$/i;

export function isUsableCrosswordClue(clue: string, answer: string): boolean {
  const words = clue.split(/\s+/).length;
  if (words < 2 || words > 14) return false;
  if (CROSSWORD_ONLY.test(clue)) return false;
  return checkClue(clue, answer).length === 0;
}

/**
 * Definizioni dei cruciverba raggruppate per parola del lessico (solo parole presenti nel lessico,
 * così restano fuori nomi propri, sigle e forme flesse).
 */
export function loadCrosswordClues(datasets: string, lexicon: Map<string, LexiconEntry>): Map<string, string[]> {
  const dir = join(datasets, 'huggingface/cruciverb-it__evalita2026/task_1/datasets');
  const byWord = new Map<string, Set<string>>();
  for (const f of EVALITA_FILES) {
    const path = join(dir, f);
    if (!existsSync(path)) continue;
    const rows = parseCsv(readFileSync(path, 'utf8'));
    const head = rows[0] ?? [];
    const ci = head.indexOf('clue');
    const ai = head.indexOf('answer');
    for (const r of rows.slice(1)) {
      const clue = r[ci]?.trim().replace(/\s+/g, ' ').replace(/\.$/, '');
      const norm = normalizeWord(r[ai] ?? '');
      if (!clue || !lexicon.has(norm)) continue;
      if (!isUsableCrosswordClue(clue, lexicon.get(norm)!.word)) continue;
      let set = byWord.get(norm);
      if (!set) byWord.set(norm, (set = new Set()));
      set.add(clue);
    }
  }
  return new Map([...byWord].map(([w, s]) => [w, [...s]]));
}

/** Fino a `max` definizioni per parola, scelte a caso con seme. */
export function sampleClues(clues: string[], max: number, seed: number): string[] {
  return shuffle(clues, mulberry32(seed)).slice(0, max);
}
