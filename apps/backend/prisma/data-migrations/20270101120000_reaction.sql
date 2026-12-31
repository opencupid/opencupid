-- One-off data migration: copies smiles (LikedProfile) and passes (HiddenProfile)
-- into Reaction. Run it on any database that has users.
--
-- Run AFTER migration 20270101120000_reaction and BEFORE the new backend and worker
-- start, with the old ones stopped: a smile saved in between would be missing from
-- the new table, or its match would be recorded on one side only.
--
--   psql "$DATABASE_URL" \
--     -f apps/backend/prisma/data-migrations/20270101120000_reaction.sql
--
-- Fails without changing anything if Reaction already has rows. The old tables are
-- left as they are, so the previous release still runs on them.

\set ON_ERROR_STOP on

BEGIN;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM "Reaction") THEN
    RAISE EXCEPTION 'Reaction is not empty: the data has been moved already';
  END IF;
END $$;

-- "closedAt" is when the smile left the recipient's inbox list. For a match that is
-- when the two started to talk, whose time wasn't recorded, so it is set to now.
-- A dismissal doesn't close a match: a dismissed smile that was returned is listed.
INSERT INTO "Reaction" (
  "id", "fromId", "toId", "kind", "isAnonymous", "reactedAt", "matchedAt",
  "notifiedAt", "emailedAt", "seenAt", "closedAt"
)
SELECT
  l."id", l."fromId", l."toId", 'SMILE', l."isAnonymous", l."createdAt",
  CASE WHEN r."id" IS NOT NULL THEN GREATEST(l."createdAt", r."createdAt") END,
  l."createdAt", l."emailedAt", l."seenAt",
  CASE
    WHEN r."id" IS NULL THEN l."hiddenByRecipientAt"
    WHEN NOT l."isNew" OR EXISTS (
      SELECT 1 FROM "Conversation" c
      WHERE c."status" <> 'DISCARDED'
        AND (
          (c."profileAId" = l."fromId" AND c."profileBId" = l."toId")
          OR (c."profileAId" = l."toId" AND c."profileBId" = l."fromId")
        )
    ) THEN now()
  END
FROM "LikedProfile" l
LEFT JOIN "LikedProfile" r ON r."fromId" = l."toId" AND r."toId" = l."fromId";

-- A smile and a pass in the same direction exclude each other, so a conflict here
-- is an error.
INSERT INTO "Reaction" ("id", "fromId", "toId", "kind", "reactedAt")
SELECT "id", "fromId", "toId", 'PASS', "createdAt" FROM "HiddenProfile";

COMMIT;

SELECT "kind", count(*), count("matchedAt") AS matched, count("closedAt") AS closed
FROM "Reaction" GROUP BY "kind";
