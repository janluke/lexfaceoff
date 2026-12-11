-- A player who leaves a duel in differita (quits, or never sends the game) has abandoned it:
-- the other player wins, unless they abandon too, in which case the duel is discarded.
ALTER TABLE duel ADD COLUMN IF NOT EXISTS a_abandoned boolean NOT NULL DEFAULT false;
ALTER TABLE duel ADD COLUMN IF NOT EXISTS b_abandoned boolean NOT NULL DEFAULT false;
