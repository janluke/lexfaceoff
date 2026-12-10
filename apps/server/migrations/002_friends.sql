-- Amici: ogni utente ha un codice amico; una riga per coppia (user_a < user_b).
CREATE TABLE IF NOT EXISTS profile (
  user_id      text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  friend_code  text NOT NULL UNIQUE,
  last_seen    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS friendship (
  user_a        text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  user_b        text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  requested_by  text NOT NULL,
  status        text NOT NULL CHECK (status IN ('pending', 'accepted')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_a, user_b),
  -- COLLATE "C": stesso ordine del confronto in JavaScript (friends.ts, pair), qualunque sia la collation del database.
  CHECK (user_a COLLATE "C" < user_b COLLATE "C")
);
CREATE INDEX IF NOT EXISTS friendship_b ON friendship (user_b);

-- Inviti diretti a un amico: a una sfida asincrona o a un duello online (codice stanza).
CREATE TABLE IF NOT EXISTS invite (
  id            bigserial PRIMARY KEY,
  from_user     text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  to_user       text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('challenge', 'duel')),
  ref           text NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  seen          boolean NOT NULL DEFAULT false,
  UNIQUE (from_user, to_user, kind, ref)
);
CREATE INDEX IF NOT EXISTS invite_to ON invite (to_user, created_at DESC);
