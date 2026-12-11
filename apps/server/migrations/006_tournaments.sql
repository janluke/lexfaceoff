-- Online tournaments between friends.
-- The bracket/schedule and the results live in `state` (the game-core Tournament JSON);
-- the tables below hold who is invited, the words of each match and what each player did.
CREATE TABLE IF NOT EXISTS tournament (
  id            text PRIMARY KEY,
  organizer_id  text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  name          text NOT NULL,
  format        text NOT NULL CHECK (format IN ('round-robin', 'knockout')),
  -- knockout: time to play each round's match once it opens
  match_hours   int CHECK (match_hours BETWEEN 1 AND 168),
  -- round robin: every match is open from the start and the whole tournament ends at ends_at
  duration_days int CHECK (duration_days BETWEEN 1 AND 60),
  ends_at       timestamptz,
  status        text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'running', 'finished', 'cancelled')),
  state         jsonb,
  created_at    timestamptz NOT NULL DEFAULT now(),
  started_at    timestamptz,
  ended_at      timestamptz,
  CHECK ((format = 'knockout' AND match_hours IS NOT NULL) OR (format = 'round-robin' AND duration_days IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS tournament_organizer ON tournament (organizer_id, created_at DESC);

CREATE TABLE IF NOT EXISTS tournament_player (
  tournament_id  text NOT NULL REFERENCES tournament(id) ON DELETE CASCADE,
  user_id        text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  status         text NOT NULL CHECK (status IN ('invited', 'joined', 'declined')),
  invited_at     timestamptz NOT NULL DEFAULT now(),
  responded_at   timestamptz,
  PRIMARY KEY (tournament_id, user_id)
);
CREATE INDEX IF NOT EXISTS tournament_player_user ON tournament_player (user_id, status);

-- One row per match once it opens (round robin: all at the start; knockout: round by round):
-- the shared words and the deadline.
CREATE TABLE IF NOT EXISTS tournament_match (
  tournament_id  text NOT NULL REFERENCES tournament(id) ON DELETE CASCADE,
  match_id       text NOT NULL,
  round          int NOT NULL,
  player_a       text NOT NULL,
  player_b       text NOT NULL,
  seed           bigint NOT NULL,
  quiz_ids       text[] NOT NULL,
  opens_at       timestamptz NOT NULL DEFAULT now(),
  deadline       timestamptz NOT NULL,
  -- played live instead: the room, who opened it and when (differita is paused meanwhile)
  live_room      text,
  live_by        text,
  live_at        timestamptz,
  -- live result: the duel's winner (the duel is decided on the clock, not on words solved)
  live_winner    text,
  decided_at     timestamptz,
  PRIMARY KEY (tournament_id, match_id)
);
CREATE INDEX IF NOT EXISTS tournament_match_a ON tournament_match (player_a) WHERE decided_at IS NULL;
CREATE INDEX IF NOT EXISTS tournament_match_b ON tournament_match (player_b) WHERE decided_at IS NULL;

-- What a player did in a match (outcome and seconds per word, no audio).
CREATE TABLE IF NOT EXISTS tournament_entry (
  tournament_id  text NOT NULL,
  match_id       text NOT NULL,
  user_id        text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  solved         int NOT NULL,
  tiebreak_ms    int NOT NULL,
  words          jsonb NOT NULL,
  finished_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tournament_id, match_id, user_id),
  FOREIGN KEY (tournament_id, match_id) REFERENCES tournament_match(tournament_id, match_id) ON DELETE CASCADE
);
