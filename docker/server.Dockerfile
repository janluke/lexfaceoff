# Server locale (Worker con wrangler dev) che serve anche l'app web già compilata.
# Usato da docker-compose.yml: non serve per il deploy su Cloudflare.
FROM node:26-bookworm-slim
WORKDIR /app
# Node 25+ no longer bundles corepack: install it from npm.
RUN npm install -g corepack@0.37.0 && corepack enable
COPY . .
RUN pnpm install --frozen-lockfile
# App web servita dal Worker allo stesso indirizzo delle API ("/" = stessa origine).
RUN cd apps/game && EXPO_PUBLIC_SERVER_URL=/ pnpm build:web
EXPOSE 8787
CMD ["sh", "docker/server-start.sh"]
