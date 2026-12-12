import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PACKAGE_DIR = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const DATA_DIR = join(PACKAGE_DIR, 'data');
export const OUT_DIR = join(PACKAGE_DIR, 'out');
export const LEXICON_PATH = join(DATA_DIR, 'lexicon-it.jsonl');
export const NAMES_PATH = join(DATA_DIR, 'names-it.jsonl');

/** Cartella dei dataset scaricati (vedi datasets/README.md nei file di progetto). */
export function datasetsDir(cli?: string): string {
  const dir = cli ?? process.env.LEXFACEOFF_DATASETS ?? '/mnt/project-files/datasets';
  if (!existsSync(dir)) throw new Error(`Cartella dei dataset non trovata: ${dir} (usa --datasets o LEXFACEOFF_DATASETS)`);
  return dir;
}

/** Semplice lettura di opzioni `--nome valore` e `--flag`. */
export function parseArgs(argv: string[]): Record<string, string | true> {
  const out: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (!a.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      out[a.slice(2)] = next;
      i++;
    } else out[a.slice(2)] = true;
  }
  return out;
}
