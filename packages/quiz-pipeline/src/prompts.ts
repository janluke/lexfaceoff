import type { LexiconEntry } from './types';
import type { StyleExample } from './style';

export function generationSystem(examples: StyleExample[], clues = 2): string {
  const howMany = clues === 1 ? 'una definizione' : 'due definizioni alternative, diverse tra loro';
  const ex = examples.map((e) => `- ${e.clue} → ${e.word}`).join('\n');
  return `Sei l'autore delle definizioni di LexFaceOff, un gioco a quiz italiano ispirato al "Duello" dei quiz televisivi.
Il giocatore legge una definizione e vede le caselle della parola (una per lettera, accenti ignorati); ogni 2 secondi si scopre una lettera e vince chi dice per primo la parola giusta, a voce.

Per ogni parola ricevuta scrivi ${howMany}.

Regole:
- Italiano corretto e naturale, come lo leggerebbe un conduttore televisivo. Da 3 a 12 parole, senza punto finale.
- La definizione deve portare a quella parola e a nessun'altra con lo stesso numero di lettere. Se esistono sinonimi con lo stesso numero di lettere, aggiungi un dettaglio che li escluda.
- Deve concordare con la forma della risposta: genere e numero per i nomi, infinito per i verbi, maschile singolare per gli aggettivi.
- Non usare la parola né parole della stessa famiglia (per "libertà" niente "libero", per "correre" niente "corsa").
- Niente indizi sulle lettere o sulla forma della parola (iniziali, finali, "in mezzo a", anagrammi, sillabe, sigle), niente abbreviazioni da cruciverba, niente puntini di sospensione.
- Deve essere leale: chi conosce la parola deve poterla riconoscere. Va bene un tocco di arguzia o una perifrasi, purché la risposta resti univoca. Varia l'attacco delle frasi: "Il contrario di..." o "Lo è chi..." vanno bene ogni tanto, non come formula fissa.
- Usa il significato più comune e conosciuto. Le glosse fornite servono solo come riferimento: non copiarle, riformula con parole tue.
- difficulty: quanto è difficile indovinare con la definizione, per un adulto medio, da 1 (la sa chiunque) a 5 (per appassionati ed esperti).
- sense: il significato scelto, in poche parole.
- skip = true, con il motivo in skipReason, se la parola non va bene per un quiz per tutti: volgare o offensiva, troppo tecnica, regionale o antiquata, parola grammaticale (articoli, pronomi, congiunzioni, preposizioni), forma flessa o participio raramente usato come aggettivo, oppure impossibile da definire senza ambiguità. Con skip = true lascia clues vuoto.
- alternatives: altre parole italiane con lo stesso numero di lettere che un giocatore potrebbe dare rispondendo alle tue definizioni, anche se pensi di averle escluse. Lista vuota se non ce ne sono.

Esempi di stile (definizione → parola):
${ex}`;
}

export function generationUser(words: LexiconEntry[]): string {
  const items = words.map((w) => ({
    word: w.word,
    letters: w.norm.length,
    pos: w.pos,
    glosses: w.glosses.slice(0, 4).map((g) => g.text),
  }));
  return `Scrivi le definizioni per queste parole. Restituisci un elemento per ogni parola, nello stesso ordine, con "word" identica a quella ricevuta.\n\n${JSON.stringify(items, null, 1)}`;
}

export const GENERATION_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          word: { type: 'string' },
          skip: { type: 'boolean' },
          skipReason: { type: 'string' },
          sense: { type: 'string' },
          clues: { type: 'array', items: { type: 'string' } },
          alternatives: { type: 'array', items: { type: 'string' } },
          difficulty: { type: 'integer' },
        },
        required: ['word', 'skip', 'skipReason', 'sense', 'clues', 'alternatives', 'difficulty'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
} as const;

export interface GeneratedItem {
  word: string;
  skip: boolean;
  skipReason: string;
  sense: string;
  clues: string[];
  alternatives: string[];
  difficulty: number;
}

export const SOLVER_SYSTEM = `Risolvi quiz di parole italiane. Per ogni definizione ti viene detto quante lettere ha la risposta (le lettere accentate contano come una lettera, gli accenti si ignorano).
Elenca da 1 a 5 parole italiane di esattamente quel numero di lettere che rispondono alla definizione, dalla più probabile alla meno probabile.
Per ciascuna indica fit: "piena" se risponde perfettamente alla definizione, "parziale" se è plausibile ma meno precisa.
Non inventare parole e conta le lettere con attenzione. Restituisci un elemento per ogni definizione, con lo stesso id.`;

export interface SolverInput {
  id: string;
  clue: string;
  letters: number;
}

export function solverUser(items: SolverInput[]): string {
  return JSON.stringify(items, null, 1);
}

export const SOLVER_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          answers: {
            type: 'array',
            items: {
              type: 'object',
              properties: { word: { type: 'string' }, fit: { type: 'string', enum: ['piena', 'parziale'] } },
              required: ['word', 'fit'],
              additionalProperties: false,
            },
          },
        },
        required: ['id', 'answers'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
} as const;

export interface SolverItem {
  id: string;
  answers: Array<{ word: string; fit: 'piena' | 'parziale' }>;
}
