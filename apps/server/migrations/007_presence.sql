-- Presence: a player can hide their online status from friends.
ALTER TABLE profile ADD COLUMN IF NOT EXISTS hide_presence boolean NOT NULL DEFAULT false;
