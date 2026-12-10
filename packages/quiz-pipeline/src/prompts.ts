import type { LexiconEntry } from './types';
import type { StyleExample } from './style';

/** Una parola da definire, con il livello di difficoltà che la definizione deve raggiungere. */
export interface WordTask {
  entry: LexiconEntry;
  /** 1–5. */
  target: number;
}

export const LEVEL_GUIDE = `Livelli di difficoltà della definizione (target):
1. Diretta: la parola viene in mente subito a chiunque. Es. "Il contrario di allegro" → triste; "Ci si dorme sopra" → letto.
2. Chiara ma non immediata: descrive la cosa senza la formula più ovvia. Es. "Ha la gobba e attraversa il deserto" → cammello; "Si timbra prima di salire sull'autobus" → biglietto.
3. Indiretta: una perifrasi, un uso, un modo di dire o un contesto da cui risalire alla parola; serve qualche secondo di riflessione. Es. "Si scarica tutta sul capro espiatorio" → colpa; "Secondo il proverbio, lì non s'invecchia" → tavola.
4. Ingegnosa: riferimenti culturali, storici o letterari, doppi sensi leali, un dettaglio laterale invece della caratteristica principale. Chi conosce la parola la trova, ma di solito solo dopo qualche lettera. Es. "Quello del cartellino timbra e poi se ne va" → furbetto; "Ne aveva una sola Polifemo" → occhio; "La perse Cenerentola allo scoccare della mezzanotte" → scarpetta.
5. Per esperti: perifrasi sottili o riferimenti colti, oppure una parola rara definita con precisione; si risolve soprattutto grazie alle lettere che si scoprono. Es. "Il morbo dei Promessi sposi" → peste; "Scritto anonimo che diffama" → libello; "Ci si specchiava Narciso" → fonte.

Il livello dipende dalla definizione, non solo dalla parola: anche una parola comune può avere una definizione di livello 4 o 5, purché resti corretta e univoca.`;

export function generationSystem(examples: StyleExample[], clues = 2): string {
  const howMany = clues === 1 ? 'una definizione' : 'due definizioni alternative, diverse tra loro';
  const ex = examples.map((e) => `- ${e.clue} → ${e.word}`).join('\n');
  return `Sei l'autore delle definizioni di LexFaceOff, un gioco a quiz italiano ispirato al "Duello" dei quiz televisivi.
Il giocatore legge una definizione e vede le caselle della parola (una per lettera, accenti ignorati) con la prima lettera già scoperta; ogni 2 secondi si scopre un'altra lettera e vince chi dice per primo la parola giusta, a voce. I giocatori sono adulti che amano i quiz: le definizioni troppo scontate li annoiano.

Per ogni parola ricevuta scrivi ${howMany}, al livello di difficoltà richiesto (target).

${LEVEL_GUIDE}

Regole:
- Italiano corretto e naturale, come lo leggerebbe un conduttore televisivo. Da 3 a 12 parole, senza punto finale.
- Con le lettere che si scoprono la risposta deve diventare univoca: nessun'altra parola con lo stesso numero di lettere deve rispondere altrettanto bene. Se esistono sinonimi con lo stesso numero di lettere, aggiungi un dettaglio che li escluda.
- Deve concordare con la forma della risposta: genere e numero per i nomi, infinito per i verbi, maschile singolare per gli aggettivi.
- Non usare la parola né parole della stessa famiglia (per "libertà" niente "libero", per "correre" niente "corsa").
- Niente indizi sulle lettere o sulla forma della parola (iniziali, finali, "in mezzo a", anagrammi, sillabe, sigle), niente abbreviazioni da cruciverba, niente puntini di sospensione.
- Deve essere leale: difficile non vuol dire sbagliata o vaga. Chi conosce la parola, una volta trovata, deve pensare "giusto!". Varia l'attacco delle frasi: "Il contrario di..." o "Lo è chi..." vanno bene ogni tanto, non come formula fissa.
- Le glosse fornite servono solo come riferimento: non copiarle, riformula con parole tue.
- difficulty: il livello (1–5) che pensi di aver davvero raggiunto, con la stessa scala.
- sense: il significato scelto, in poche parole.
- skip = true, con il motivo in skipReason, se la parola non va bene per un quiz per tutti: volgare o offensiva, troppo tecnica, regionale o antiquata, parola grammaticale (articoli, pronomi, congiunzioni, preposizioni), forma flessa o participio raramente usato come aggettivo, oppure impossibile da definire senza ambiguità. Con skip = true lascia clues vuoto.
- alternatives: altre parole italiane con lo stesso numero di lettere che un giocatore potrebbe dare rispondendo alle tue definizioni, anche se pensi di averle escluse. Lista vuota se non ce ne sono.

Esempi di stile (definizione → parola; sono di livelli diversi):
${ex}`;
}

export function generationUser(tasks: WordTask[]): string {
  const items = tasks.map(({ entry: w, target }) => ({
    word: w.word,
    letters: w.norm.length,
    target,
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

export const SOLVER_SYSTEM = `Risolvi quiz di parole italiane. Per ogni definizione ricevi lo schema della risposta: una casella per lettera, "_" per le lettere ancora coperte (gli accenti si ignorano, le lettere accentate contano come una lettera). La prima lettera e qualche altra sono già scoperte, come nel gioco.
Elenca da 1 a 5 parole italiane che rispettano lo schema (stessa lunghezza, stesse lettere nelle posizioni scoperte) e rispondono alla definizione, dalla più probabile alla meno probabile.
Per ciascuna indica fit: "piena" se risponde perfettamente alla definizione, "parziale" se è plausibile ma meno precisa.
Non inventare parole e controlla lo schema lettera per lettera. Restituisci un elemento per ogni definizione, con lo stesso id.`;

export interface SolverInput {
  id: string;
  clue: string;
  /** Es. "p _ s _ a". */
  pattern: string;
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
