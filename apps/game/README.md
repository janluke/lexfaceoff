# LexFaceOff, il gioco

App Expo (React Native + TypeScript) per Android, con export web/PWA per desktop e iPhone.

## Avvio

```sh
pnpm install
pnpm model        # una volta: scarica il modello Vosk italiano (voce nel browser)
pnpm game         # server di sviluppo web (http://localhost:8081)
pnpm game:build   # export statico in apps/game/dist (da pubblicare su qualunque hosting statico)
```

Android: `cd apps/game && npx expo run:android` (serve l'SDK Android) oppure una build EAS.

## Come è fatto

- Regole e stato della partita: `packages/game-core` (`match-state.ts`, `deck.ts`), uguali per app e server.
- Quiz: `packages/quiz-data/quizzes-it.json`, rigenerato dai lotti della pipeline con `pnpm quizzes`.
- Voce: `src/voice/index.native.ts` usa il riconoscitore del sistema (expo-speech-recognition) con i candidati
  come suggerimenti; `src/voice/index.ts` (web) usa Vosk WASM con il vocabolario ristretto ai candidati.
  I file statici della voce web (worker, wasm, lessico, modello) li copia in `public/` lo script `scripts/prepare-web.mjs`.
- Input: tastiera a schermo sempre presente; su PC funziona anche la tastiera fisica (Invio conferma, Spazio passa).
  La risposta si controlla da sola quando hai scritto tutte le lettere.
- Testi: `src/i18n/it.json` (i18next). Per una nuova lingua basta un altro file e il relativo archivio di quiz.
- Salvataggi locali (AsyncStorage): impostazioni, record per difficoltà, ultime 600 parole viste (per non riproporle).
