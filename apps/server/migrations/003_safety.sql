-- Sicurezza: blocchi e segnalazioni tra giocatori.
CREATE TABLE IF NOT EXISTS block (
  blocker     text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  blocked     text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker, blocked)
);
CREATE INDEX IF NOT EXISTS block_blocked ON block (blocked);

CREATE TABLE IF NOT EXISTS report (
  id          bigserial PRIMARY KEY,
  reporter    text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  reported    text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  reason      text NOT NULL,
  context     text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  handled     boolean NOT NULL DEFAULT false
);
