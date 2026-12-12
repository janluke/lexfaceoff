# Server di LexFaceOff (Cloudflare Workers)

| Percorso | Cosa fa | Dove vive lo stato |
|---|---|---|
| `POST /api/rooms`, `GET /api/rooms/:code/ws?token=` | Duelli online in tempo reale | Un Durable Object per stanza (`DuelRoom`), stessa logica dell'app (`game-core/src/room.ts`) |
| `/api/auth/*`, `GET /api/username` | Account (Better Auth): email e password, Google se configurato; nome utente univoco; data di nascita e colore dell'avatar, eliminazione dell'account | Postgres |
| `GET /api/me/stats` | Statistiche del profilo (partite online, parole indovinate, tempo medio) | Postgres |
| `GET/POST /api/friends`, `POST /api/friends/:id/accept\|remove`, `POST /api/invites`, `POST /api/invites/:id/seen\|accept\|decline\|cancel`, `POST /api/me/presence` | Amici: codice amico, richieste, presenza (online, in partita, visto X fa, stato nascosto), inviti a sfide e duelli | Postgres + `UserHub` |
| `GET /api/live?token=` | Canale live dell'app: presenza degli amici e inviti in tempo reale (rifiuto e annullo compresi) | Un Durable Object per utente (`UserHub`) |
| `POST /api/users/:id/block\|unblock\|report`, `GET /api/me/blocked`, `GET /api/me/video`, `GET /api/turn` | Sicurezza e video: blocchi, segnalazioni (coda da controllare a mano), stato del video, server STUN/TURN | Postgres |
| `POST /api/challenges`, `GET /api/challenges/:id`, `POST /api/challenges/:id/entries`, `GET /api/me/challenges` | Sfide asincrone: stesse parole per tutti, classifica | Postgres |

L'app usa un token bearer (header `Authorization`), niente cookie, così funziona uguale sul web e nell'app nativa.
Non ci sono ospiti: ogni percorso `/api/` tranne `/api/auth/*` e `/api/health` richiede un account con il profilo completo
(`401 unauthorized` senza sessione, `403 profile-incomplete` se manca la data di nascita, per esempio dopo l'iscrizione con Google).
La data di nascita si dichiara una volta sola e non si cambia più (il video è solo per maggiorenni).

## App web e anteprime dei link

Il Worker serve anche l'app web (`apps/game/dist`, cartella `assets` in `wrangler.jsonc`): un solo indirizzo per app e API.
Per i link d'invito (`?challenge=`, `?friend=`, `?room=`, e i vecchi `?sfida=`, `?amico=`, `?stanza=`, sfide via link) riscrive i meta Open Graph, così su WhatsApp e
Telegram l'anteprima dice per esempio "Anna ti sfida a LexFaceOff · Record da battere: 7 parole", con l'immagine `og.png`.
Compila l'app con `EXPO_PUBLIC_SERVER_URL=/` per usare lo stesso indirizzo.

Il modello Vosk (48 MB) supera il limite di 25 MB per file degli asset di Workers ed è escluso (`.assetsignore`):
l'app lo scarica dal mirror su Hugging Face (`janluke/vosk-models`). `EXPO_PUBLIC_VOSK_MODEL_URL` lo cambia.

## In locale

Il modo più semplice è `docker compose up --build` dalla radice della repo: avvia Postgres, applica le
migrazioni e lancia questo server (con l'app web) su http://localhost:8787. Per sviluppare con ricarica
automatica, dal dev container o con il solo Postgres del compose (vedi il README principale):

```sh
docker compose up -d db   # o un Postgres qualsiasi: imposta DATABASE_URL e localConnectionString in wrangler.jsonc
pnpm --filter server migrate   # di default usa postgres://lfo:lfo@localhost:5432/lexfaceoff
cp apps/server/.dev.vars.example apps/server/.dev.vars

pnpm game:build   # facoltativo: così il server locale serve anche l'app (con anteprime dei link)
pnpm run server   # http://localhost:8787 (workerd locale, niente account Cloudflare)
pnpm game         # l'app web in sviluppo usa da sola il server su :8787
```

I duelli online funzionano anche senza Postgres; account e sfide no.

## Pubblicazione (da fare, servono gli account)

1. Neon: crea il progetto e lancia la migrazione con la sua `DATABASE_URL`.
2. Cloudflare: `wrangler hyperdrive create lexfaceoff-db --connection-string=<Neon>` e metti l'id in `wrangler.jsonc`.
3. `wrangler secret put BETTER_AUTH_SECRET` (una stringa casuale lunga), imposta `PUBLIC_URL` e `ALLOWED_ORIGINS` (dominio dell'app web).
4. Compila l'app web con `EXPO_PUBLIC_SERVER_URL=/`, poi `pnpm --filter server deploy`
   (app e API sullo stesso Worker). Per l'app Android: `EXPO_PUBLIC_SERVER_URL` e `EXPO_PUBLIC_WEB_URL` = indirizzo del Worker.
5. Video: crea una chiave TURN in Cloudflare Realtime e `wrangler secret put TURN_KEY_ID` / `TURN_KEY_API_TOKEN`
   (senza, solo STUN: funziona per la maggior parte delle reti ma non tutte).
6. Accesso con Google: `wrangler secret put GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET` (vedi sotto, con l'URI
   di reindirizzamento `<PUBLIC_URL>/api/auth/callback/google`). Senza, nell'app il pulsante resta visibile ma disattivato.

## Accesso con Google

Per ora solo nell'app web: "Continua con Google" sta in cima al dialog del profilo (iscrizione e accesso). A Google
chiediamo solo l'email (scope `openid email`): niente nome, cognome o foto. Dopo Google il profilo è incompleto
(manca il nome utente, e la data di nascita) e l'app apre "Completa il tuo profilo" prima di continuare.

## Nomi utente

Ogni giocatore ha un nome utente univoco, senza distinzione tra maiuscole e minuscole (indice su `lower(name)`):
3-20 caratteri tra lettere, numeri, punto e trattino basso (regole in `game-core`, `normalizeUsername`).
`GET /api/username?name=` dice se è libero, anche prima di avere un account. Finché un account ha il nome
provvisorio `~...` (dopo Google, o perché il vecchio nome non rispettava le regole o era doppio, migrazione 010)
il profilo è incompleto.

Per provarlo in locale:

1. Google Cloud Console → API e servizi → Credenziali → Crea credenziali → ID client OAuth, tipo "Applicazione web".
2. Origini JavaScript autorizzate: `http://localhost:8787` (e `http://localhost:8081` se usi `pnpm game`).
3. URI di reindirizzamento autorizzati: `http://localhost:8787/api/auth/callback/google`.
4. In `apps/server/.dev.vars` aggiungi `GOOGLE_CLIENT_ID=...` e `GOOGLE_CLIENT_SECRET=...`, poi riavvia `pnpm run server`.

Con `docker compose up --build` mettile invece in un file `.env` nella radice della repo (`GOOGLE_CLIENT_ID=...`
 e `GOOGLE_CLIENT_SECRET=...`): il compose le passa al server.

## Video nel duello

WebRTC diretto tra i due browser; la stanza del duello fa da segnalazione (messaggi `rtc` girati all'altro giocatore).
Ognuno decide per sé camera e microfono nella sala d'attesa: non serve che li accendano entrambi. La chiamata parte
quando almeno uno ha la camera accesa e il server lo permette (amici accettati, entrambi maggiorenni con data di nascita
non modificabile, nessun blocco, mai con avversari casuali); chi non accende niente vede e sente l'altro senza mandare nulla.
In partita la camera si può solo mettere in pausa, e solo da chi l'aveva accesa prima di iniziare. Spenta di default, niente registrazioni.

## Presenza e inviti in tempo reale

L'app tiene aperto un WebSocket (`/api/live`) verso il proprio `UserHub`: online = almeno un'app aperta (sul telefono
solo in primo piano), "in partita" lo segnala la stanza del duello, offline dopo 10 s senza connessioni (così un
ricaricamento non fa lampeggiare lo stato). Chi nasconde il proprio stato risulta sempre non in linea. Gli inviti a un
duello arrivano subito all'amico con l'app aperta (Accetta/Rifiuta); chi invita sa subito se l'amico ha rifiutato.
"Segnala e blocca" salva la segnalazione nella tabella `report` e blocca il giocatore. Nell'app Android il video usa
`react-native-webrtc` (stesso codice del browser): serve una build nativa (`npx expo run:android` o EAS), non Expo Go.

## Limiti noti

- Gli inviti arrivano in tempo reale solo con l'app aperta: per avvisare a app chiusa serviranno le notifiche push
  (Expo Notifications su Android, Web Push per la PWA).

- Il server manda ai client la parola in gioco (serve per il controllo immediato e per la voce). Tra amici va bene;
  per tornei o classifiche pubbliche andrà tenuta sul server.
- Le sfide asincrone si fidano dei tempi mandati dal client: il server controlla solo ordine delle parole e totale entro 60 s.
