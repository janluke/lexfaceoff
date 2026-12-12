# Quiz pipeline

Genera i quiz di LexFaceOff (definizione + parola) con Claude, a partire da dati con licenza aperta.

## Come funziona

1. **Lessico** (`pnpm prepare-lexicon`): prende i lemmi italiani del Wikizionario (estrazione kaikki.org, CC BY-SA)
   e i lessemi di Wikidata (CC0), tiene nomi, aggettivi, verbi all'infinito e avverbi di 4–12 lettere senza
   trattini né maiuscole, scarta forme flesse e voci solo volgari/offensive. Tiene le parole con frequenza
   Zipf ≥ 1,5 nei sottotitoli OpenSubtitles (FrequencyWords) o presenti nel Vocabolario di base De Mauro.
   Risultato: `data/lexicon-it.jsonl` (circa 24.500 parole, non versionato).
   Con `--min-zipf 0` tiene anche le parole rare (usato dal lotto 006, quando le parole comuni erano finite).
   Le voci che hanno solo glosse del tipo "plurale di..." vengono scartate come forme flesse.
2. **Scelta delle parole**: ogni parola riceve un livello richiesto (1–5), lo stesso numero di parole per livello.
   Per il livello t si usano parole di difficoltà lessicale t o t-1, con seme fisso. Le parole già presenti
   in `batches/` non vengono riproposte.
   Si scartano anche le parole che il modello vocale offline non conosce (`data/vosk-small-it-vocab.txt`, da `pnpm model`
   nella radice): `pnpm quizzes` le toglierebbe comunque dall'archivio.
   Con `--spread` i livelli richiesti (`--levels`) si assegnano a turno, senza guardare la difficoltà lessicale:
   serve quando le parole rimaste sono tutte rare o tutte nomi propri, per non finire tutte ai livelli alti.
3. **Generazione**: Claude riceve 20 parole per richiesta, con le glosse dei dizionari come riferimento
   (da non copiare), e scrive una definizione (due con `--clues 2`) in stile televisivo al livello richiesto,
   seguendo una scala con esempi (`LEVEL_GUIDE` in `src/prompts.ts`): dal livello 1 "chiara ma non scontata"
   al livello 5 "da enigmista". Indica il livello raggiunto e le possibili risposte alternative, e può scartare
   parole non adatte (volgari, tecniche, grammaticali...).
4. **Verifica**:
   - controlli automatici (`src/checks.ts`): la parola o una della stessa famiglia non compare nella definizione,
     niente giochi sulle lettere ("In mezzo ai badili", iniziali, anagrammi...), lunghezza ragionevole;
   - **risolutore**: un'altra richiesta a Claude vede la definizione e lo schema della parola con la prima lettera
     e circa il 30% delle lettere interne scoperte, come nel gioco, e propone fino a 5 risposte. La definizione
     passa se la parola è tra le risposte compatibili e nessun'altra parola compatibile è pienamente corretta.
5. **Verifica dei fatti** (`src/factcheck.ts`, salta con `--no-factcheck`): un'altra richiesta a Claude rilegge
   i quiz accettati e cerca errori di contenuto (fatti sbagliati, relazioni invertite, attribuzioni errate), che il
   risolutore non vede perché controlla solo che la definizione porti alla parola. Un errore si sostituisce con la
   correzione proposta solo se questa supera regole e risolutore, altrimenti il quiz viene scartato; i dubbi restano,
   segnati nelle colonne `verifica_fatti` e `nota_fatti` di `review.csv`.
6. **Difficoltà iniziale** (`src/difficulty.ts`): 75% livello della definizione indicato da Claude e 25% lessicale
   (frequenza Zipf, lunghezza, Vocabolario di base), +0,05 se il risolutore non ha dato la parola come prima risposta.
   Livelli 1–5. Va ricalibrata con i dati delle partite.

## Uso

```bash
pnpm install
export LEXFACEOFF_ANTHROPIC_API_KEY=...       # accetta anche LEXFACEOFF_ANTHOPIC_KEY
export LEXFACEOFF_DATASETS=/percorso/datasets  # default /mnt/project-files/datasets
pnpm --filter @lexfaceoff/quiz-pipeline prepare-lexicon
pnpm --filter @lexfaceoff/quiz-pipeline generate --batch prova --count 50
```

Opzioni di `generate`: `--count`, `--lexicon`, `--spread`, `--second-clue`, `--vosk-vocab`, `--seed`, `--model` (default `claude-opus-5-5`), `--solver-model`,
`--effort` e `--solver-effort` (default `low`), `--clues` (1 o 2, default 1), `--no-batch-api`, `--internal-examples` (default 30),
`--concurrency` (default 4), `--out`, `--dry-run` (stampa il prompt senza chiamare l'API).

Per default le richieste passano dall'API Message Batches (metà prezzo, di solito pronte in pochi minuti,
al massimo 24 ore). `--no-batch-api` usa le chiamate dirette, utili per prove veloci.

Ogni lotto scrive `quizzes.json`, `rejected.json` (con i motivi), `review.csv` (da rivedere a mano) e
`report.md` (statistiche e spesa stimata). I lotti approvati vanno in `batches/`.

La chiave viene passata esplicitamente al client e l'indirizzo dell'API è fisso a `https://api.anthropic.com`
(si può cambiare con `LEXFACEOFF_ANTHROPIC_BASE_URL`).

## Nomi famosi

`pnpm prepare-names` interroga Wikidata (CC0) per Paesi, città, comuni, fiumi, isole, mitologia, personaggi biblici e
letterari e persone famose (italiane e di una quarantina di Paesi), e scrive `data/names-it.jsonl`. La notorietà si
stima dal numero di edizioni di Wikipedia che hanno una voce (soglie in `NAME_CLASSES`, `src/names.ts`). Per le
persone la risposta è il cognome; se più voci hanno lo stesso nome, il referente è la più nota. A Claude arriva il
referente (`refersTo`) e scarta i nomi che un giocatore adulto italiano non conoscerebbe. Servono la rete verso
query.wikidata.org (dietro un proxy: `NODE_USE_ENV_PROXY=1`); i risultati restano in cache in `data/wikidata/`.

```bash
pnpm --filter @lexfaceoff/quiz-pipeline prepare-names
pnpm --filter @lexfaceoff/quiz-pipeline generate --batch nomi-001 --lexicon data/names-it.jsonl --spread --levels 1,2,3,4 --count 20000
```

## Seconde definizioni

`generate --second-clue` sceglie parole che nei lotti hanno già esattamente un quiz (senza dubbi aperti della verifica
dei fatti), prima le più comuni, e chiede a Claude una definizione nuova che arrivi alla parola da un'altra strada.
Il quiz nuovo ha un id diverso ma la stessa parola: chi divide l'archivio deve tenere insieme i quiz della stessa parola.

```bash
pnpm --filter @lexfaceoff/quiz-pipeline generate --batch seconde-001 --second-clue --levels 1,2,3 --count 10000
```

## Verifica dei fatti

`pnpm factcheck` rilegge con Claude le definizioni già nei lotti (`batches/`) e cerca solo errori oggettivi:
fatti sbagliati, relazioni invertite (es. "A Catania la si inzuppa con la brioche" → granita, mentre è la brioche
che si inzuppa), attribuzioni errate o leggende date per certe, definizioni che non descrivono la parola, errori
di concordanza. Per ogni quiz dà `ok`, `errore` o `dubbio`, con il motivo e una correzione proposta.
Non modifica i lotti: le correzioni si applicano dopo con `apply-factcheck`.

```bash
pnpm --filter @lexfaceoff/quiz-pipeline factcheck --sample 500 --seed 1   # campione casuale
pnpm --filter @lexfaceoff/quiz-pipeline factcheck --all                   # tutti i quiz
```

Opzioni: `--model` (default `claude-opus-5-5`), `--effort` (default `low`), `--per-request` (default 25),
`--no-batch-api`, `--out`, `--dry-run`, `--resume-batch <id>` (riprende un batch già inviato). Scrive `factcheck.json`,
`factcheck-review.csv` (solo errori e dubbi) e `report.md` con la spesa e la stima per tutto l'archivio.

```bash
pnpm --filter @lexfaceoff/quiz-pipeline apply-factcheck --from packages/quiz-pipeline/out/factcheck-tutti
pnpm quizzes   # rigenera l'archivio del gioco
```

`apply-factcheck` sostituisce la definizione solo per gli errori la cui correzione supera regole e risolutore
(l'id del quiz non cambia, la definizione vecchia resta in `factcheck.previousClue`). Gli altri errori e tutti i
dubbi restano invariati e finiscono in `da-rivedere.csv`; le sostituzioni fatte in `corrette.csv`.

## Dati e licenze

- Le definizioni sono scritte da Claude; i dizionari servono solo da riferimento per il significato.
  Le fonti del lemma sono registrate in ogni quiz (`sources`) per l'attribuzione (Wikizionario CC BY-SA, Wikidata CC0).
- Gli esempi di stile "interni" vengono da cruciverba con licenza non commerciale (EVALITA 2026 / ITA_CW):
  sono letti dal disco solo per il prompt e **non** finiscono nella repo né nei quiz.
