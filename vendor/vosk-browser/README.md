# vosk-browser (ricompilato)

File compilati di [janluke/vosk-browser](https://github.com/janluke/vosk-browser), fork di
[lichess-org/vosk-browser](https://github.com/lichess-org/vosk-browser), branch
`claude/max-alternatives-1796931226` (commit `099b66a`).

L'unica differenza da lichess è `recognizer.setMaxAlternatives(n)`: i risultati finali hanno
`alternatives: [{ text, confidence }]` con le n ipotesi migliori. Il gioco accetta la risposta
se la soluzione è tra queste (vedi `apps/game/src/voice/index.ts`). Se lichess accetta la
modifica, questa cartella si toglie e si torna al pacchetto npm.

L'API è quella del master di lichess (`createModel(modelUrl, resolver, logLevel)`), non quella
del pacchetto npm 0.0.3 (`createVoskClient`), il cui sorgente non è pubblicato.

## Ricompilare

Serve Docker. Il builder di lichess ha già Kaldi compilato, ci vogliono pochi minuti.

```sh
git clone -b claude/max-alternatives-1796931226 https://github.com/janluke/vosk-browser
cd vosk-browser
git clone https://github.com/alphacep/vosk-api.git vosk
git -C vosk checkout d714dff8d34e1aac6492e25b6610228c5c397116
mkdir -p lib/dist
docker run --rm -v "$PWD":/io -w /io schlawg/vosk-wasm-builder:0.0.1 make -C src
cd lib && pnpm install --ignore-workspace && pnpm run build
cp dist/* <lexfaceoff>/vendor/vosk-browser/dist/
```
