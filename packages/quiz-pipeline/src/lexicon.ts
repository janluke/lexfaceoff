import { createReadStream, readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { createGunzip } from 'node:zlib';
import { join } from 'node:path';
import { normalizeWord } from '@lexfaceoff/game-core';
import { parseCsv } from './csv';
import type { Gloss, LexiconEntry, Pos } from './types';

/** Solo lettere minuscole italiane: esclude nomi propri, sigle, locuzioni e trattini. */
const WORD_RE = /^[a-zàèéìíòóù]+$/;
export const MIN_LEN = 4;
export const MAX_LEN = 12;

const KAIKKI_POS: Record<string, Pos> = { noun: 'noun', adj: 'adj', verb: 'verb', adv: 'adv' };
const WIKIDATA_POS: Record<string, Pos> = { sostantivo: 'noun', aggettivo: 'adj', verbo: 'verb', avverbio: 'adv' };

/** Etichette del Wikizionario che segnaliamo; le prime tre escludono la parola. */
export const BLOCKING_FLAGS = ['vulgar', 'offensive', 'derogatory'];
const TRACKED_FLAGS = new Set([...BLOCKING_FLAGS, 'obsolete', 'archaic', 'rare', 'regional', 'dialectal', 'literary', 'slang']);

const BAD_GLOSS = /definizione mancante|approfondimento|citazioni|aggiungila tu/i;
/** Glosses that only point to another form ("plurale di ricciuto"): such entries are inflected forms. */
const INFLECTION_GLOSS = /^(plurale|femminile|maschile|singolare|participio|gerundio|forma)\b[^,;]* di\b/i;

export function cleanGloss(g: string): string {
  return g
    .replace(/\(\s*tassonomia\s*\)/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,;.:])/g, '$1')
    .trim();
}

export function isValidLemma(word: string): boolean {
  if (!WORD_RE.test(word)) return false;
  const n = normalizeWord(word).length;
  return n >= MIN_LEN && n <= MAX_LEN;
}

/** Frequenze OpenSubtitles (FrequencyWords): parola → Zipf. */
export async function loadZipf(path: string): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  let total = 0;
  const rl = createInterface({ input: createReadStream(path, 'utf8'), crlfDelay: Infinity });
  for await (const line of rl) {
    const sp = line.lastIndexOf(' ');
    if (sp < 0) continue;
    const w = line.slice(0, sp);
    const c = Number(line.slice(sp + 1));
    if (!Number.isFinite(c)) continue;
    total += c;
    counts.set(w, (counts.get(w) ?? 0) + c);
  }
  const zipf = new Map<string, number>();
  for (const [w, c] of counts) zipf.set(w, Math.log10((c / total) * 1e9));
  return zipf;
}

export function loadDeMauro(path: string): Set<string> {
  return new Set(
    readFileSync(path, 'utf8')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean),
  );
}

interface Acc {
  word: string;
  pos: Set<Pos>;
  glosses: Gloss[];
  flags: Set<string>;
  sources: Set<'wiktionary' | 'wikidata'>;
  /** Vero se almeno un senso non è volgare/offensivo. */
  hasCleanSense: boolean;
}

function acc(map: Map<string, Acc>, word: string): Acc {
  let a = map.get(word);
  if (!a) {
    a = { word, pos: new Set(), glosses: [], flags: new Set(), sources: new Set(), hasCleanSense: false };
    map.set(word, a);
  }
  return a;
}

interface KaikkiSense {
  glosses?: string[];
  tags?: string[];
  form_of?: unknown;
}
interface KaikkiEntry {
  word: string;
  lang_code?: string;
  pos?: string;
  tags?: string[];
  senses?: KaikkiSense[];
}

/** Lemmi italiani dal Wikizionario (estrazione kaikki.org, CC BY-SA). */
export async function readKaikki(path: string, into: Map<string, Acc>): Promise<number> {
  let n = 0;
  const rl = createInterface({ input: createReadStream(path).pipe(createGunzip()), crlfDelay: Infinity });
  for await (const line of rl) {
    // Filtro veloce prima del parse: la maggior parte delle righe sono forme flesse o altre lingue.
    if (!line.includes('"lang_code": "it"')) continue;
    const e = JSON.parse(line) as KaikkiEntry;
    if (e.lang_code !== 'it') continue;
    const pos = KAIKKI_POS[e.pos ?? ''];
    if (!pos || !isValidLemma(e.word)) continue;
    if (e.tags?.includes('form-of')) continue;
    // Infiniti pronominali ("sentirsi", "pentirsi"): meglio il verbo semplice.
    if (pos === 'verb' && /(rsi|rsene)$/.test(e.word)) continue;
    const a = acc(into, e.word);
    let added = false;
    for (const s of e.senses ?? []) {
      if (s.form_of || s.tags?.includes('form-of')) continue;
      const tags = s.tags ?? [];
      for (const t of tags) if (TRACKED_FLAGS.has(t)) a.flags.add(t);
      const blocking = tags.some((t) => BLOCKING_FLAGS.includes(t));
      for (const g of s.glosses ?? []) {
        const text = cleanGloss(g);
        if (text.length < 3 || BAD_GLOSS.test(text)) continue;
        a.glosses.push({ pos, text, source: 'wiktionary' });
        added = true;
        if (!blocking) a.hasCleanSense = true;
      }
    }
    if (added) {
      a.pos.add(pos);
      a.sources.add('wiktionary');
      n++;
    }
  }
  return n;
}

/** Lessemi italiani di Wikidata con glosse (CC0). */
export function readWikidata(path: string, into: Map<string, Acc>): number {
  const rows = parseCsv(readFileSync(path, 'utf8'));
  let n = 0;
  for (const r of rows.slice(1)) {
    const [, lemma, cat, , glossa] = r;
    const pos = WIKIDATA_POS[cat ?? ''];
    if (!pos || !lemma || !glossa || !isValidLemma(lemma)) continue;
    const a = acc(into, lemma);
    const text = cleanGloss(glossa);
    if (a.glosses.some((g) => g.text.toLowerCase() === text.toLowerCase())) continue;
    a.glosses.push({ pos, text, source: 'wikidata' });
    a.pos.add(pos);
    a.sources.add('wikidata');
    a.hasCleanSense = true;
    n++;
  }
  return n;
}

export interface BuildOptions {
  datasets: string;
  /** Zipf minimo per le parole fuori dal Vocabolario di base. */
  minZipf: number;
}

export async function buildLexicon(opts: BuildOptions): Promise<{ entries: LexiconEntry[]; stats: Record<string, number> }> {
  const d = opts.datasets;
  const zipf = await loadZipf(join(d, 'frequenze/FrequencyWords-it_full.txt'));
  const deMauro = loadDeMauro(join(d, 'de-mauro/vocabolario-di-base-lemmi.txt'));
  const map = new Map<string, Acc>();
  const kaikki = await readKaikki(join(d, 'kaikki/it-extract.jsonl.gz'), map);
  const wikidata = readWikidata(join(d, 'wikidata/lessemi-italiani-glosse.csv'), map);

  const entries: LexiconEntry[] = [];
  let lowFreq = 0;
  let blocked = 0;
  for (const a of map.values()) {
    if (a.glosses.length === 0) continue;
    if (a.glosses.every((g) => INFLECTION_GLOSS.test(g.text))) continue;
    if (!a.hasCleanSense) {
      blocked++;
      continue;
    }
    const z = zipf.get(a.word) ?? 0;
    const dm = deMauro.has(a.word);
    if (!dm && z < opts.minZipf) {
      lowFreq++;
      continue;
    }
    entries.push({
      word: a.word,
      norm: normalizeWord(a.word),
      pos: [...a.pos].sort(),
      glosses: a.glosses.slice(0, 6),
      zipf: Math.round(z * 100) / 100,
      deMauro: dm,
      flags: [...a.flags].sort(),
      sources: [...a.sources].sort(),
    });
  }
  entries.sort((x, y) => y.zipf - x.zipf || x.word.localeCompare(y.word));
  return {
    entries,
    stats: { kaikkiEntries: kaikki, wikidataGlosses: wikidata, merged: map.size, blocked, lowFreq, kept: entries.length },
  };
}
