-- Unique usernames (case-insensitive) instead of free display names.
-- Existing names that break the username rules (game-core normalizeUsername) or clash with an older
-- account get a "~" placeholder: the profile becomes incomplete and the app asks for a username.
-- Repeatable: placeholders are left alone and the index is created once.
UPDATE "user" u SET name = '~' || substr(md5(u.id), 1, 16)
WHERE u.name NOT LIKE '~%' AND (
  length(u.name) NOT BETWEEN 3 AND 20
  OR u.name !~ '^[A-Za-z0-9]([A-Za-z0-9_.]*[A-Za-z0-9_])?$'
  OR u.name LIKE '%..%'
  OR EXISTS (
    SELECT 1 FROM "user" o
    WHERE lower(o.name) = lower(u.name) AND o.id <> u.id
      AND (o."createdAt", o.id) < (u."createdAt", u.id)
  )
);

CREATE UNIQUE INDEX IF NOT EXISTS user_name_lower_key ON "user" (lower(name));
