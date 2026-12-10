// Crea o aggiorna le tabelle: quelle di Better Auth (dalla configurazione) e le nostre (migrations/*.sql).
// Uso: DATABASE_URL=postgres://... node scripts/migrate.ts
// Senza DATABASE_URL usa il Postgres di sviluppo (`docker compose up -d db`), come wrangler.jsonc.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { getMigrations } from 'better-auth/db/migration';
import { authOptions } from '../src/auth-config.ts';

const url = process.env.DATABASE_URL || 'postgres://lfo:lfo@localhost:5432/lexfaceoff';
const pool = new pg.Pool({ connectionString: url });
const { runMigrations, toBeCreated, toBeAdded } = await getMigrations(
  authOptions(pool, { secret: 'migrazione', baseURL: 'http://localhost', trustedOrigins: [] }),
);
console.log(`Better Auth: ${toBeCreated.length} tabelle da creare, ${toBeAdded.length} da aggiornare`);
await runMigrations();
const dir = join(import.meta.dirname, '../migrations');
for (const f of readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
  await pool.query(readFileSync(join(dir, f), 'utf8'));
  console.log(`applicata ${f}`);
}
await pool.end();
