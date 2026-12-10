# Server di LexFaceOff (Cloudflare Workers)

- `POST /api/rooms` crea una stanza di duello e restituisce il codice.
- `GET /api/rooms/:code/ws` WebSocket della stanza: un Durable Object (`DuelRoom`) per stanza
  tiene la partita con la stessa logica dell'app (`packages/game-core/src/room.ts`) e usa gli allarmi per il tempo.

## In locale

```sh
pnpm --filter server dev   # http://localhost:8787 (workerd locale, niente account Cloudflare)
pnpm game                  # l'app web in sviluppo usa da sola il server su :8787
```

## Pubblicazione

Serve un account Cloudflare (piano gratuito: Workers + Durable Objects SQLite).
`pnpm --filter server deploy`, poi compila l'app con `EXPO_PUBLIC_SERVER_URL=https://<worker>.workers.dev`
e imposta `ALLOWED_ORIGINS` in `wrangler.jsonc` sul dominio dell'app web.

Limite noto: il server manda ai client anche la parola in gioco (serve a controllare subito la risposta
e a suggerirla al riconoscimento vocale). Tra amici va bene; per tornei o classifiche servirà tenerla sul server.
