-- Guest (anonymous) accounts are gone: online play needs a registered account.
-- Remove the guests left from the old plugin, with everything linked to them (ON DELETE CASCADE),
-- then drop the column. Repeatable: does nothing once the column is gone or on a fresh database.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = current_schema() AND table_name = 'user' AND column_name = 'isAnonymous'
  ) THEN
    DELETE FROM "user" WHERE "isAnonymous";
    ALTER TABLE "user" DROP COLUMN "isAnonymous";
  END IF;
END $$;
