-- Random duels in differita are paired before anyone plays: players looking for an opponent wait here.
CREATE TABLE IF NOT EXISTS duel_seek (
  user_id    text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  -- level when the search started: pairing prefers the closest one
  rating     integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Random duels created by the old flow (played first, opponent later) and still without an opponent are dropped.
UPDATE duel SET status = 'cancelled', finished_at = now()
WHERE kind = 'random' AND status = 'open' AND player_b IS NULL;

-- Who cancelled a random duel before playing it (no consequences for anyone).
ALTER TABLE duel ADD COLUMN IF NOT EXISTS cancelled_by text REFERENCES "user"(id) ON DELETE SET NULL;
