import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { normalizeWord } from '@lexfaceoff/game-core';
import { MAX_LEN, MIN_LEN } from './lexicon';
import type { LexiconEntry } from './types';

/**
 * Famous proper names from Wikidata (CC0): countries, cities, rivers, mythology, famous people...
 * Fame is approximated by the number of Wikipedia editions with an article on the item (sitelinks).
 * Thresholds were picked by looking at samples: below them most names are unknown to an average Italian player.
 */
export interface NameClass {
  /** Short id, also the cache file name. */
  id: string;
  /** SPARQL triple pattern selecting the items (variable ?item). */
  pattern: string;
  minSitelinks: number;
  /** People are answered with their family name (or their single-word name, e.g. "Michelangelo"). */
  person?: boolean;
}

const place = (id: string, q: string, min: number): NameClass => ({ id, pattern: `?item wdt:P31 wd:${q}`, minSitelinks: min });
const people = (country: string, min: number): NameClass => ({
  id: `people-${country}`,
  pattern: `?item wdt:P31 wd:Q5 ; wdt:P27 wd:${country}`,
  minSitelinks: min,
  person: true,
});

/** Italy and the states that preceded it (Kingdom of Italy, Florence, Venice, Rome, ancient Greece...). */
const ITALIAN_STATES = ['Q38', 'Q172579', 'Q148540', 'Q4948', 'Q170174', 'Q1747689', 'Q17167', 'Q2277', 'Q11772'];
/** Countries whose famous people Italian players often know. */
const OTHER_STATES = [
  'Q142', 'Q70972', 'Q30', 'Q145', 'Q174193', 'Q183', 'Q43287', 'Q12548', 'Q29', 'Q15180', 'Q159', 'Q34266', 'Q39', 'Q40',
  'Q28513', 'Q55', 'Q31', 'Q34', 'Q20', 'Q35', 'Q33', 'Q36', 'Q213', 'Q28', 'Q41', 'Q45', 'Q155', 'Q414', 'Q96', 'Q17',
  'Q148', 'Q668', 'Q79', 'Q801', 'Q43', 'Q16', 'Q408', 'Q664',
];

export const NAME_CLASSES: NameClass[] = [
  place('country', 'Q6256', 20),
  place('state', 'Q3624078', 20),
  place('historical-country', 'Q3024240', 40),
  place('capital', 'Q5119', 30),
  place('comune', 'Q747074', 60),
  place('big-city', 'Q1549591', 90),
  place('region', 'Q16110', 1),
  place('province', 'Q15089', 1),
  place('us-state', 'Q35657', 1),
  place('river', 'Q4022', 35),
  place('lake', 'Q23397', 35),
  place('mountain', 'Q8502', 35),
  place('volcano', 'Q8072', 30),
  place('island', 'Q23442', 35),
  place('mountain-range', 'Q46831', 30),
  place('sea', 'Q165', 20),
  place('desert', 'Q8514', 25),
  place('ancient-city', 'Q15661340', 30),
  place('empire', 'Q48349', 30),
  place('greek-deity', 'Q22989102', 15),
  place('greek-mythology', 'Q22988604', 20),
  place('roman-deity', 'Q11688446', 10),
  place('biblical-figure', 'Q20643955', 30),
  place('literary-character', 'Q3658341', 30),
  place('fictional-human', 'Q15632617', 30),
  place('constellation', 'Q8928', 30),
  place('planet', 'Q3504248', 10),
  ...ITALIAN_STATES.map((c) => people(c, 30)),
  ...OTHER_STATES.map((c) => people(c, 60)),
];

function query(c: NameClass): string {
  return `SELECT ?item ?label ?desc ?fam ?links WHERE { ${c.pattern} . ?item wikibase:sitelinks ?links . FILTER(?links >= ${c.minSitelinks})
 ?item rdfs:label ?label FILTER(lang(?label)="it")
 OPTIONAL { ?item schema:description ?desc FILTER(lang(?desc)="it") }
 OPTIONAL { ?item wdt:P734 ?f . ?f rdfs:label ?fam FILTER(lang(?fam)="it" || lang(?fam)="mul") } }`;
}

interface Binding {
  item: { value: string };
  label: { value: string };
  desc?: { value: string };
  fam?: { value: string };
  links: { value: string };
}

/** Runs (or reads from the cache) the query of each class. Results are cached as JSON in `cacheDir`. */
export async function fetchNameClasses(cacheDir: string, log: (m: string) => void): Promise<Map<NameClass, Binding[]>> {
  mkdirSync(cacheDir, { recursive: true });
  const out = new Map<NameClass, Binding[]>();
  for (const c of NAME_CLASSES) {
    const file = join(cacheDir, `${c.id}.json`);
    if (!existsSync(file)) {
      const url = `https://query.wikidata.org/sparql?query=${encodeURIComponent(query(c))}`;
      const res = await fetch(url, {
        headers: { Accept: 'application/sparql-results+json', 'User-Agent': 'lexfaceoff-quiz-pipeline/0.1' },
      });
      if (!res.ok) {
        log(`  ${c.id}: HTTP ${res.status}, skipped (run again to retry)`);
        continue;
      }
      writeFileSync(file, await res.text());
    }
    const bindings = (JSON.parse(readFileSync(file, 'utf8')) as { results: { bindings: Binding[] } }).results.bindings;
    log(`  ${c.id}: ${bindings.length}`);
    out.set(c, bindings);
  }
  return out;
}

const NAME_RE = /^[A-ZÀ-Ú][a-zà-ú]+$/;

/** The single-word answer for an item, or undefined if it has none (e.g. "Nuova Zelanda"). */
export function answerFor(label: string, familyName: string | undefined, person: boolean): string | undefined {
  const w = person && familyName && label.endsWith(` ${familyName}`) ? familyName : label;
  if (!NAME_RE.test(w)) return undefined;
  const n = normalizeWord(w).length;
  return n >= MIN_LEN && n <= MAX_LEN ? w : undefined;
}

/**
 * Turns the query results into lexicon entries, one per answer: when several items share a name
 * ("Verdi"), the one with more sitelinks is the referent.
 */
export function buildNames(results: Map<NameClass, Binding[]>, zipf: Map<string, number>): LexiconEntry[] {
  const best = new Map<string, { links: number; entry: LexiconEntry }>();
  for (const [c, bindings] of results) {
    for (const b of bindings) {
      const word = answerFor(b.label.value, b.fam?.value, c.person === true);
      if (!word) continue;
      const links = Number(b.links.value);
      const norm = normalizeWord(word);
      const prev = best.get(norm);
      if (prev && prev.links >= links) continue;
      const desc = b.desc?.value ?? '';
      const referent = desc ? `${b.label.value}, ${desc}` : b.label.value;
      best.set(norm, {
        links,
        entry: {
          word,
          norm,
          pos: ['name'],
          glosses: desc ? [{ pos: 'name', text: desc, source: 'wikidata' }] : [],
          zipf: Math.round((zipf.get(word.toLowerCase()) ?? 0) * 100) / 100,
          deMauro: false,
          flags: [],
          sources: ['wikidata'],
          referent,
          wikidata: b.item.value.split('/').pop()!,
        },
      });
    }
  }
  return [...best.values()].sort((a, b) => b.links - a.links).map((x) => x.entry);
}
