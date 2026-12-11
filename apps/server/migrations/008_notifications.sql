-- Notifications behind the bell: what appeared after this moment counts as "new".
-- NULL = the panel was never opened, so everything is new.
ALTER TABLE profile ADD COLUMN IF NOT EXISTS notifications_seen_at timestamptz;
