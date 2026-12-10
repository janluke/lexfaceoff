/**
 * Verifica dei fatti sulle definizioni già generate: cerca fatti sbagliati, relazioni invertite
 * ("la granita si inzuppa nella brioche"), attribuzioni errate, definizioni che non descrivono la parola.
 * Non giudica lo stile né la difficoltà: quelli li controllano la generazione e il risolutore.
 */

export const FACTCHECK_SYSTEM = `Sei il redattore che controlla i fatti nelle definizioni di LexFaceOff, un gioco a quiz italiano in stile televisivo: il giocatore legge una definizione e deve indovinare la parola.
Le definizioni sono volutamente indirette: metafore, doppi sensi e perifrasi sono leciti e non sono errori. Il tuo compito è trovare solo ciò che un esperto o un giocatore attento contesterebbe come SBAGLIATO.

Per ogni quiz ricevi la parola (word), il significato inteso (sense) e la definizione (clue). Controlla:
- fatto_sbagliato: un dato falso o impreciso (storia, geografia, scienza, letteratura, sport, date, numeri, chi ha fatto o detto cosa).
- relazione_invertita: soggetto e oggetto scambiati o ruoli rovesciati (es. "A Catania la si inzuppa con la brioche" → granita: in realtà è la brioche che si inzuppa nella granita).
- attribuzione: citazione, opera o invenzione attribuita alla persona sbagliata, o leggenda presentata come fatto certo.
- non_descrive: la definizione non si adatta alla parola nel significato inteso, o descrive meglio un'altra cosa.
- grammatica: la definizione non concorda con la risposta (genere, numero, forma del verbo) o non è italiano corretto.
- altro: qualsiasi altro errore oggettivo.

verdict:
- "ok": nessun errore oggettivo. È il caso normale: non cercare problemi dove non ci sono, non criticare stile, difficoltà o originalità.
- "errore": sei sicuro che ci sia un errore oggettivo.
- "dubbio": l'affermazione è discutibile, imprecisa o vera solo in parte, e un giocatore esperto potrebbe contestarla.

Per "errore" e "dubbio": category, reason (una frase che spiega l'errore) e fix (una definizione corretta che mantenga l'idea e il livello di difficoltà, da 3 a 12 parole, senza la parola né parole della sua famiglia, senza punto finale). Per "ok": category "nessuno", reason e fix vuoti.
Restituisci un elemento per ogni quiz, con lo stesso id.`;

export interface FactcheckInput {
  id: string;
  word: string;
  sense: string;
  clue: string;
}

export function factcheckUser(items: FactcheckInput[]): string {
  return JSON.stringify(items, null, 1);
}

export const FACTCHECK_CATEGORIES = [
  'nessuno',
  'fatto_sbagliato',
  'relazione_invertita',
  'attribuzione',
  'non_descrive',
  'grammatica',
  'altro',
] as const;

export const FACTCHECK_SCHEMA = {
  type: 'object',
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          verdict: { type: 'string', enum: ['ok', 'errore', 'dubbio'] },
          category: { type: 'string', enum: [...FACTCHECK_CATEGORIES] },
          reason: { type: 'string' },
          fix: { type: 'string' },
        },
        required: ['id', 'verdict', 'category', 'reason', 'fix'],
        additionalProperties: false,
      },
    },
  },
  required: ['items'],
  additionalProperties: false,
} as const;

export interface FactcheckItem {
  id: string;
  verdict: 'ok' | 'errore' | 'dubbio';
  category: (typeof FACTCHECK_CATEGORIES)[number];
  reason: string;
  fix: string;
}
