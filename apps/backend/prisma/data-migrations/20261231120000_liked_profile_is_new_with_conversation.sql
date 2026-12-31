-- One-off data fix for the interaction inbox (#1861). There is no schema change.
--
-- Run AFTER the new backend is deployed, on any database that has users. The old
-- backend left "isNew" set on a smile that made a match between two people who
-- already talked. The new inbox would list that match as new.
--
-- Clears "isNew" on both smiles of every match whose pair has a conversation
-- that isn't discarded, as InteractionService.like now does. Safe to run again.
--
--   psql "$DATABASE_URL" \
--     -f apps/backend/prisma/data-migrations/20261231120000_liked_profile_is_new_with_conversation.sql

\set ON_ERROR_STOP on

UPDATE "LikedProfile" l
SET "isNew" = false
WHERE l."isNew"
  AND EXISTS (
    SELECT 1 FROM "LikedProfile" r
    WHERE r."fromId" = l."toId" AND r."toId" = l."fromId"
  )
  AND EXISTS (
    SELECT 1 FROM "Conversation" c
    WHERE c."status" <> 'DISCARDED'
      AND (
        (c."profileAId" = l."fromId" AND c."profileBId" = l."toId")
        OR (c."profileAId" = l."toId" AND c."profileBId" = l."fromId")
      )
  );
