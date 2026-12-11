-- Player level (Elo). Only asynchronous duels on the same words change it.
CREATE TABLE IF NOT EXISTS player_rating (
  user_id     text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  rating      int NOT NULL DEFAULT 1200,
  games       int NOT NULL DEFAULT 0,
  wins        int NOT NULL DEFAULT 0,
  draws       int NOT NULL DEFAULT 0,
  losses      int NOT NULL DEFAULT 0,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- Asynchronous 1-on-1 duels ("in differita"): both players get the same words and play whenever they want.
-- kind = 'random': player_b is assigned when someone claims the duel; 'friend': player_b is the invited friend.
CREATE TABLE IF NOT EXISTS duel (
  id               text PRIMARY KEY,
  kind             text NOT NULL CHECK (kind IN ('random', 'friend')),
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'finished', 'cancelled', 'declined', 'expired')),
  curve            text NOT NULL,
  seed             bigint NOT NULL,
  -- short quiz ids, in order: they stay valid even if the quiz archive changes
  quiz_ids         text[] NOT NULL,
  player_a         text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  player_b         text REFERENCES "user"(id) ON DELETE CASCADE,
  -- rating of player_a when the duel was created: used to offer random duels to players of a similar level
  a_rating         int NOT NULL,
  -- when each player received the words; a game started and never sent counts as abandoned
  a_started_at     timestamptz,
  b_started_at     timestamptz,
  -- outcome and seconds per word (no audio is kept)
  a_solved         int,
  a_tiebreak_ms    int,
  a_words          jsonb,
  a_finished_at    timestamptz,
  b_solved         int,
  b_tiebreak_ms    int,
  b_words          jsonb,
  b_finished_at    timestamptz,
  -- rating change applied when the duel finished
  a_delta          int,
  b_delta          int,
  created_at       timestamptz NOT NULL DEFAULT now(),
  finished_at      timestamptz,
  CHECK (player_b IS NULL OR player_b <> player_a)
);
CREATE INDEX IF NOT EXISTS duel_a ON duel (player_a, created_at DESC);
CREATE INDEX IF NOT EXISTS duel_b ON duel (player_b, created_at DESC);
-- Random duels waiting for an opponent (player_a has already played).
CREATE INDEX IF NOT EXISTS duel_open_random ON duel (a_rating) WHERE kind = 'random' AND status = 'open' AND player_b IS NULL;
