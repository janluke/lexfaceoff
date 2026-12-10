-- Sfide asincrone: chi crea fissa le parole, chiunque abbia il link può giocarle una volta.
CREATE TABLE IF NOT EXISTS challenge (
  id          text PRIMARY KEY,
  creator_id  text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  curve       text NOT NULL,
  seed        bigint NOT NULL,
  -- id brevi delle parole, nell'ordine: restano validi anche se l'archivio dei quiz cambia
  quiz_ids    text[] NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS challenge_creator ON challenge (creator_id, created_at DESC);

CREATE TABLE IF NOT EXISTS challenge_entry (
  challenge_id  text NOT NULL REFERENCES challenge(id) ON DELETE CASCADE,
  user_id       text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  name          text NOT NULL,
  solved        int NOT NULL,
  tiebreak_ms   int NOT NULL,
  -- esito e secondi per parola (nessuna registrazione audio)
  words         jsonb NOT NULL,
  finished_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (challenge_id, user_id)
);
CREATE INDEX IF NOT EXISTS challenge_entry_user ON challenge_entry (user_id, finished_at DESC);
