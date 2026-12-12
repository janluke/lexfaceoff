-- Games in differita (duels, challenges, tournament matches) are played on the server, in a SoloRun
-- Durable Object: the client only gets the run id, never the words or their ids. One run per player
-- per game: starting again resumes the same run, a finished one can't be replayed.
CREATE TABLE IF NOT EXISTS game_run (
  id          text PRIMARY KEY,
  user_id     text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('duel', 'challenge', 'tournament')),
  -- duel id, challenge id, or "tournament_id/match_id"
  ref         text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  UNIQUE (user_id, kind, ref)
);
CREATE INDEX IF NOT EXISTS game_run_ref ON game_run (kind, ref);

-- Games whose answers came systematically faster than the quiz difficulty allows: repeated ones
-- take the account out of ranked matchmaking.
CREATE TABLE IF NOT EXISTS suspect_game (
  run_id     text PRIMARY KEY REFERENCES game_run(id) ON DELETE CASCADE,
  user_id    text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  solved     int NOT NULL,
  fast       int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS suspect_game_user ON suspect_game (user_id, created_at DESC);
