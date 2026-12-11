-- Challenges to a chosen player (also not a friend): a duel in differita that starts as a proposal
-- ('proposed') and opens when the challenged player accepts.
ALTER TABLE duel DROP CONSTRAINT IF EXISTS duel_kind_check;
ALTER TABLE duel ADD CONSTRAINT duel_kind_check CHECK (kind IN ('random', 'friend', 'challenge'));
ALTER TABLE duel DROP CONSTRAINT IF EXISTS duel_status_check;
ALTER TABLE duel ADD CONSTRAINT duel_status_check
  CHECK (status IN ('proposed', 'open', 'finished', 'cancelled', 'declined', 'expired'));
-- the challenger withdrew the proposal before it was accepted
ALTER TABLE duel ADD COLUMN IF NOT EXISTS cancelled_by text REFERENCES "user"(id) ON DELETE SET NULL;

-- Who is online right now (the live channel is open), for the list of players you can challenge.
CREATE TABLE IF NOT EXISTS online_player (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  since   timestamptz NOT NULL DEFAULT now()
);
