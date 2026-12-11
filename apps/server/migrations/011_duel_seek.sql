-- Random duels in differita are paired before anyone plays: players looking for an opponent wait here.
CREATE TABLE IF NOT EXISTS duel_seek (
  user_id    text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  -- level when the search started: pairing prefers the closest one
  rating     integer NOT NULL,
  -- level range the player requires (± points), NULL = automatic window that widens with waiting time
  range      integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Random duels created by the old flow (played first, opponent later) and still without an opponent are dropped.
UPDATE duel SET status = 'cancelled', finished_at = now()
WHERE kind = 'random' AND status = 'open' AND player_b IS NULL;
