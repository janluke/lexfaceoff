#!/usr/bin/env bash
# Prima preparazione del dev container: pnpm, dipendenze, .dev.vars del server, tabelle in Postgres.
set -euo pipefail
# Il volume dello store nasce di root: lo diamo all'utente del container.
sudo chown node:node /pnpm-store
# The image already ships pnpm; it switches by itself to the version in package.json ("packageManager").
pnpm --version
pnpm install --frozen-lockfile
cp -n apps/server/.dev.vars.example apps/server/.dev.vars || true
# Postgres può metterci qualche secondo a partire la prima volta.
for i in $(seq 1 30); do
  pnpm --filter server migrate && exit 0
  echo "Postgres non ancora pronto, riprovo..."; sleep 2
done
exit 1
