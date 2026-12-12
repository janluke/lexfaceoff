/** Parts of speech allowed in the game ('name' = famous proper name: person, place, character...). */
export type Pos = 'noun' | 'adj' | 'verb' | 'adv' | 'name';

export interface Gloss {
  pos: Pos;
  text: string;
  /** Da dove viene la glossa usata come riferimento (mai copiata nella definizione finale). */
  source: 'wiktionary' | 'wikidata';
}

/** Una voce del lessico candidato, prodotta da `prepare-lexicon`. */
export interface LexiconEntry {
  /** Forma di dizionario, con accenti (es. "libertà"). */
  word: string;
  /** Forma normalizzata delle caselle (es. "liberta"). */
  norm: string;
  pos: Pos[];
  glosses: Gloss[];
  /** Frequenza su scala Zipf (OpenSubtitles); 0 se la parola non compare. */
  zipf: number;
  /** Presente nel Vocabolario di base De Mauro. */
  deMauro: boolean;
  /** Etichette di registro trovate nel Wikizionario (volgare, arcaico, regionale...). */
  flags: string[];
  sources: Array<'wiktionary' | 'wikidata'>;
  /** Proper names only: who or what the name refers to (Wikidata label and description). */
  referent?: string;
  /** Proper names only: Wikidata item id, for attribution and deduplication. */
  wikidata?: string;
}

export interface Difficulty {
  /** 1 (facilissima) – 5 (difficilissima). */
  level: number;
  /** Punteggio continuo 0–1 da cui deriva il livello. */
  score: number;
  /** Componente lessicale (frequenza + lunghezza), 0–1. */
  lexical: number;
  /** Stima di Claude sulla definizione, 1–5, se disponibile. */
  clueRating?: number;
}

/** Un quiz pronto per il gioco. */
export interface Quiz {
  id: string;
  lang: 'it';
  word: string;
  norm: string;
  length: number;
  pos: Pos[];
  clue: string;
  /** Livello richiesto a Claude per la definizione (1–5). */
  targetLevel: number;
  /** Il significato a cui si riferisce la definizione, in breve. */
  sense: string;
  difficulty: Difficulty;
  zipf: number;
  deMauro: boolean;
  verification: Verification;
  /** Fonti del lemma (per attribuzione). */
  sources: Array<'wiktionary' | 'wikidata'>;
  /** Proper names only: who or what the name refers to. */
  referent?: string;
  model: string;
  batch: string;
  createdAt: string;
  /** Esito della verifica dei fatti, se è stata fatta e ha trovato qualcosa (errore corretto o dubbio). */
  factcheck?: FactcheckNote;
}

export interface FactcheckNote {
  verdict: 'errore' | 'dubbio';
  category: string;
  reason: string;
  /** Per un errore corretto: la definizione sostituita. */
  previousClue?: string;
  /** Per un dubbio: la correzione proposta, da valutare a mano. */
  proposedFix?: string;
}

export interface Verification {
  /** Lo schema con le lettere scoperte mostrato al risolutore (es. "p _ s _ a"). */
  pattern: string;
  /** Il risolutore ha dato la parola come prima risposta. */
  solvedFirst: boolean;
  /** Il risolutore ha trovato la parola tra le sue risposte. */
  solved: boolean;
  /** Altre parole della stessa lunghezza che il risolutore giudica pienamente corrette. */
  otherFullAnswers: string[];
  /** Problemi trovati dai controlli automatici (vuoto se superati). */
  ruleIssues: string[];
}
