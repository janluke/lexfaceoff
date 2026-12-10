import { normalizeWord } from './normalize';

export interface LexiconEntry {
  /** Forma scritta come la conosce il riconoscitore (con accenti). */
  word: string;
  /** Frequenza relativa d'uso (più alta = più comune). */
  freq: number;
}

/**
 * Parole compatibili con ciò che il giocatore vede: stessa lunghezza
 * e lettere coincidenti nelle posizioni visibili.
 * Non usa la risposta: la lista dipende solo da informazioni pubbliche.
 */
export function findCandidates(
  lexicon: readonly LexiconEntry[],
  length: number,
  mask: readonly (string | null)[],
  limit = 1000,
): LexiconEntry[] {
  const out: LexiconEntry[] = [];
  const known = mask.map((ch) => (ch === null ? null : normalizeWord(ch)));
  for (const entry of lexicon) {
    const n = normalizeWord(entry.word);
    if (n.length !== length) continue;
    let ok = true;
    for (let i = 0; i < known.length; i++) {
      const k = known[i];
      if (k && n[i] !== k) { ok = false; break; }
    }
    if (ok) out.push(entry);
  }
  out.sort((a, b) => b.freq - a.freq);
  return out.slice(0, limit);
}

/** Distrattori per soluzione, come in near-words-it.json (vedi scripts/build-near-words.mjs). */
export type NearWords = Readonly<Record<string, string>>;

/**
 * Parole quasi uguali alla soluzione (stessa radice, desinenza diversa) che il riconoscitore
 * deve conoscere per non scambiarle con la soluzione. Ogni voce è codificata come
 * "<lettere in comune con la soluzione><resto>": per "carrozzeria", "7iere" = "carrozziere".
 */
export function nearWordsFor(near: NearWords, answer: string): string[] {
  const a = answer.toLowerCase();
  const enc = near[a];
  if (!enc) return [];
  return enc.split(' ').map((item) => {
    const m = /^(\d+)(.*)$/.exec(item);
    return m ? a.slice(0, Number(m[1])) + m[2] : item;
  });
}
