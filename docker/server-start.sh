#!/bin/sh
# Entry point of the local server image: migrate, write .dev.vars from the environment, start wrangler.
set -e
cd apps/server
node scripts/migrate.ts
cp .dev.vars.example .dev.vars
# Optional Google sign-in: pass GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET to `docker compose up`.
if [ -n "$GOOGLE_CLIENT_ID" ] && [ -n "$GOOGLE_CLIENT_SECRET" ]; then
  printf 'GOOGLE_CLIENT_ID=%s\nGOOGLE_CLIENT_SECRET=%s\n' "$GOOGLE_CLIENT_ID" "$GOOGLE_CLIENT_SECRET" >> .dev.vars
fi
exec npx wrangler dev --port 8787 --ip 0.0.0.0
