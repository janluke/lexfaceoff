# Quiz pipeline

Genera i quiz di LexFaceOff (definizione + parola) con Claude, a partire da dati con licenza aperta.

## Come funziona

1. **Lessico** (`pnpm prepare-lexicon`): prende i lemmi italiani del Wikizionario (estrazione kaikki.org, CC BY-SA)
   e i lessemi di Wikidata (CC0), tiene nomi, aggettivi, verbi all'infinito e avverbi di 4–12 lettere senza
   trattini né maiuscole, scarta forme flesse e voci solo volgari/offensive. Tiene le parole con frequenza
   Zipf ≥ 2,5 nei sottotitoli OpenSubtitles (FrequencyWords) o presenti nel Vocabolario di base De Mauro.
   Risultato: `data/lexicon-it.jsonl` (circa 15.000 parole, non versionato).
2. **Scelta delle parole**: stesso numero di parole per ognuno dei 5 livelli di difficoltà lessicale,
   con seme fisso. Le parole già presenti in `batches/` non vengono riproposte.
3. **Generazione**: Claude riceve 20 parole per richiesta, con le glosse dei dizionari come riferimento
   (da non copiare), e scrive una definizione (due con `--clues 2`) in stile televisivo per parola, un giudizio di difficoltà
   e le possibili risposte alternative. Può scartare parole non adatte (volgari, tecniche, grammaticali...).
4. **Verifica**:
   - controlli automatici (`src/checks.ts`): la parola o una della stessa famiglia non compare nella definizione,
     niente giochi sulle lettere ("In mezzo ai badili", iniziali, anagrammi...), lunghezza ragionevole;
   - **risolutore alla cieca**: un'altra richiesta a Claude vede solo definizione e numero di lettere e propone
     fino a 5 risposte. La definizione passa se la parola è tra le risposte e nessun'altra parola della stessa
     lunghezza è indicata come pienamente corretta.
5. **Difficoltà iniziale** (`src/difficulty.ts`): 70% lessicale (frequenza Zipf, lunghezza, Vocabolario di base)
   e 30% giudizio di Claude, +0,05 se il risolutore non ha dato la parola come prima risposta. Livelli 1–5.
   Va ricalibrata con i dati delle partite.

## Uso

```bash
pnpm install
export LEXFACEOFF_ANTHROPIC_API_KEY=...       # accetta anche LEXFACEOFF_ANTHOPIC_KEY
export LEXFACEOFF_DATASETS=/percorso/datasets  # default /mnt/project-files/datasets
pnpm --filter @lexfaceoff/quiz-pipeline prepare-lexicon
pnpm --filter @lexfaceoff/quiz-pipeline generate --batch prova --count 50
```

Opzioni di `generate`: `--count`, `--seed`, `--model` (default `claude-opus-5-5`), `--solver-model`,
`--effort` e `--solver-effort` (default `low`), `--clues` (1 o 2, default 1), `--no-batch-api`, `--internal-examples` (default 30),
`--concurrency` (default 4), `--out`, `--dry-run` (stampa il prompt senza chiamare l'API).

Per default le richieste passano dall'API Message Batches (metà prezzo, di solito pronte in pochi minuti,
al massimo 24 ore). `--no-batch-api` usa le chiamate dirette, utili per prove veloci.

Ogni lotto scrive `quizzes.json`, `rejected.json` (con i motivi), `review.csv` (da rivedere a mano) e
`report.md` (statistiche e spesa stimata). I lotti approvati vanno in `batches/`.

La chiave viene passata esplicitamente al client e l'indirizzo dell'API è fisso a `https://api.anthropic.com`
(si può cambiare con `LEXFACEOFF_ANTHROPIC_BASE_URL`).

## Dati e licenze

- Le definizioni sono scritte da Claude; i dizionari servono solo da riferimento per il significato.
  Le fonti del lemma sono registrate in ogni quiz (`sources`) per l'attribuzione (Wikizionario CC BY-SA, Wikidata CC0).
- Gli esempi di stile "interni" vengono da cruciverba con licenza non commerciale (EVALITA 2026 / ITA_CW):
  sono letti dal disco solo per il prompt e **non** finiscono nella repo né nei quiz.
