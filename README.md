# LexFaceOff

Gioco di parole a sfida: una definizione, le caselle della parola, una lettera in più ogni 2 secondi.
Si risponde a voce o con la tastiera.

Stato: **single player e multiplayer giocabili in locale** (fase 2 e prima parte della 3). Il piano completo è nel documento di progetto.

## Provare il gioco

### Tutto insieme con Docker (consigliato)

Serve solo Docker. Avvia Postgres (con le tabelle già create), il server dei duelli/account/sfide/amici
e l'app web, tutto su un indirizzo:

```bash
docker compose up --build   # la prima volta qualche minuto; poi basta `docker compose up`
```

Apri **http://localhost:8787**. Per provare un duello o una sfida tra due giocatori usa due browser diversi
(o una finestra in incognito). `docker compose down` ferma tutto; i dati restano nel volume `db`
(`docker compose down -v` li cancella). Dopo aver cambiato il codice rilancia con `--build`.

**Dal telefono sulla stessa Wi-Fi:** apri `http://<indirizzo-del-PC>:8787` (es. `http://192.168.1.20:8787`;
l'indirizzo lo trovi con `ipconfig` su Windows o `ip addr`/`ifconfig` su Linux/Mac). Si gioca con la tastiera
a schermo; il microfono nel browser invece vuole HTTPS, quindi per provare la voce dal telefono usa un tunnel:
`cloudflared tunnel --url http://localhost:8787` e apri l'indirizzo `https://….trycloudflare.com` che stampa.
Se il telefono non si collega, controlla che il firewall del PC lasci passare la porta 8787.

### Sviluppo nel dev container (consigliato)

Serve solo Docker e VS Code con l'estensione **Dev Containers**: Node, pnpm e Postgres stanno nei container,
sul PC non si installa altro.

1. Apri la cartella della repo in VS Code e scegli **Reopen in Container** (o il comando
   *Dev Containers: Reopen in Container*). La prima volta ci vuole qualche minuto: installa le dipendenze,
   crea `apps/server/.dev.vars` e le tabelle in Postgres.
2. In due terminali di VS Code:

   ```bash
   pnpm run server   # server (duelli, account, sfide, amici) su http://localhost:8787
   pnpm game         # app su http://localhost:8081
   ```

Le porte 8081 e 8787 vengono inoltrate al PC; app e server si ricaricano da soli quando cambi il codice.
Postgres risponde su `localhost:5432` dentro il container (utente e password `lfo`, database `lexfaceoff`;
`DATABASE_URL` è già impostata). Dopo una nuova migrazione: `pnpm --filter server migrate`.
I dati restano nel volume del dev container anche quando lo chiudi; *Rebuild Container* rifà la preparazione.

### Sviluppo senza dev container

Servono Node e pnpm sul PC (vedi Requisiti) e Docker solo per Postgres. Dal compose principale si avvia
solo il database: server e app girano sul PC, con ricarica automatica.

```bash
pnpm install
docker compose up -d db                                     # solo Postgres, su localhost:5432
pnpm --filter server migrate                                # crea/aggiorna le tabelle
cp apps/server/.dev.vars.example apps/server/.dev.vars      # una volta: segreti locali del server
pnpm run server                                             # server su http://localhost:8787
pnpm game                                                   # app su http://localhost:8081
```

Non serve impostare variabili d'ambiente: migrazioni e server puntano già di default a questo Postgres
(`postgres://lfo:lfo@localhost:5432/lexfaceoff`; per un Postgres diverso imposta `DATABASE_URL` per le migrazioni
e `localConnectionString` in `apps/server/wrangler.jsonc`). `docker compose stop db` lo ferma, i dati restano nel volume.

Senza server l'app funziona lo stesso per il gioco da solo e sullo stesso dispositivo: le modalità online
semplicemente non compaiono.

## Struttura

| Cartella | Contenuto |
| --- | --- |
| `packages/game-core` | Regole condivise in TypeScript puro: partita (orologi, lettere, turni, punteggio), mazzo, stanza online, sfide |
| `packages/quiz-data` | Archivio compatto dei quiz usato da app e server (`pnpm quizzes` lo rigenera dai lotti) |
| `apps/game` | Il gioco: app Expo per Android con export web/PWA (vedi il suo README) |
| `apps/server` | Worker Cloudflare: duelli online (Durable Objects), account e sfide (Postgres) |
| `packages/quiz-pipeline` | Generazione e verifica dei quiz con Claude (vedi il suo README) |
| `apps/voice-lab` | Laboratorio web per misurare il riconoscimento vocale con Vosk (WebAssembly) |
| `scripts` | Download del modello Vosk e costruzione del lessico dei candidati |

## Requisiti

- Node.js 26 LTS (`.nvmrc`)
- pnpm, versione fissata in `package.json`: `npm install -g corepack && corepack enable` la attiva da sola (da Node 25 corepack non è più incluso)
- Docker, per avviare server e database in locale con `docker compose`

Con il dev container basta Docker (più VS Code): Node e pnpm sono già dentro.

## Avvio del laboratorio voce

```bash
pnpm install
pnpm model     # scarica il modello Vosk italiano (~50 MB) e ne estrae il vocabolario
pnpm lexicon   # opzionale: rigenera il lessico (già incluso nella repo)
pnpm lab       # avvia il server HTTPS di sviluppo
```

### Provarlo dal telefono

Il microfono nel browser funziona solo in HTTPS, per questo il server usa un certificato locale.

- **Stessa Wi-Fi (Android e iPhone):** apri sul telefono l'indirizzo `Network` mostrato da `pnpm lab`
  (es. `https://192.168.1.20:5173`) e accetta l'avviso sul certificato.
- **Android via USB, senza avvisi:** attiva il debug USB, poi `adb reverse tcp:5173 tcp:5173`
  e apri `https://localhost:5173` sul telefono.
- **Da qualsiasi rete:** `cloudflared tunnel --url https://localhost:5173 --no-tls-verify` crea un indirizzo HTTPS temporaneo.

Su iPhone il primo caricamento scarica circa 50 MB.

### Come si usa

1. Scegli la modalità: *vocabolario ristretto* (il riconoscitore sceglie solo tra le parole compatibili con lunghezza e iniziale)
   oppure *trascrizione libera*.
2. Leggi la definizione e pronuncia la risposta. Lo schermo mostra cosa ha capito.
3. Se l'hai detta giusta e non viene presa, premi **Detta giusta, non presa**. Se non la sai, **Non la so**.
4. In fondo alla pagina iniziale trovi percentuale di parole prese e ritardo (mediano e 90° percentile)
   tra la fine della tua voce e il riconoscimento. **Scarica CSV** esporta i tentativi.

`?parola=tana` nell'indirizzo mette in testa un quiz specifico, utile per prove ripetibili.

### Soglia della fase 0

Almeno il 95% delle parole dette correttamente riconosciute, con ritardo sotto i 500 ms nel 90% dei casi,
su un telefono di fascia media.

## Dati e licenze

- Modello vocale: [Vosk small-it 0.22](https://alphacephei.com/vosk/models), Apache 2.0 (non incluso, scaricato da `pnpm model`).
- Motore nel browser: [@lichess-org/vosk-browser](https://github.com/lichess-org/vosk-browser), Apache 2.0.
- Lessico `packages/lab-data/lexicon-it.json`: derivato da
  [FrequencyWords](https://github.com/hermitdave/FrequencyWords) (CC BY-SA 4.0), filtrato sulle parole note al modello.
- I 200 quiz di prova in `packages/lab-data` vengono da definizioni di cruciverba senza licenza commerciale:
  servono solo per questo test interno e non andranno nel gioco.

## Laboratorio voce nell'app Android (riconoscimento del sistema)

`apps/mobile-lab` è una piccola app Expo che usa il riconoscitore vocale di Android
([expo-speech-recognition](https://github.com/jamsch/expo-speech-recognition)), con le parole candidate passate come suggerimenti.
Serve Android 13 o superiore per la modalità offline e i suggerimenti.

Non funziona in Expo Go: serve una *development build*.

**Build locale (consigliata):**

1. Installa Android Studio (porta con sé l'SDK Android) e imposta `ANDROID_HOME`.
2. Sul telefono attiva le Opzioni sviluppatore e il Debug USB, poi collegalo al PC.
3. `cd apps/mobile-lab && npx expo run:android`

L'app si installa sul telefono e si aggiorna da sola quando cambi il codice.
Per i lanci successivi basta `pnpm --filter mobile-lab start` con il telefono sulla stessa Wi-Fi.

**Build nel cloud:** `npx eas-cli@latest build --profile development --platform android` genera un APK da installare con un link.

Nell'app, se "Solo sul dispositivo" dà errore, premi **Scarica il modello italiano offline** oppure disattiva l'opzione.
**Condividi CSV** invia i risultati (per esempio a te stesso via email o Drive).
