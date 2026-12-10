# Server locale (Worker con wrangler dev) che serve anche l'app web già compilata.
# Usato da docker-compose.yml: non serve per il deploy su Cloudflare.
FROM node:22-bookworm-slim
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
# App web servita dal Worker allo stesso indirizzo delle API ("/" = stessa origine).
RUN cd apps/game && EXPO_PUBLIC_SERVER_URL=/ pnpm build:web
RUN cp -n apps/server/.dev.vars.example apps/server/.dev.vars
EXPOSE 8787
CMD ["sh", "-c", "cd apps/server && node scripts/migrate.ts && exec npx wrangler dev --port 8787 --ip 0.0.0.0"]
