-- One-off data migration for 20261230120000_liked_profile_emailed_at and
-- 20261230130000_liked_profile_seen_at (daily smile email).
--
-- Run AFTER `prisma migrate deploy` and BEFORE the first smile digest run, on any
-- database that has users. Otherwise the first digest counts every old smile.
--
-- `cutoff` is the time the new backend was deployed, in UTC. Smiles sent before
-- it were each emailed as they were sent, so they are marked as emailed and seen.
-- Later ones are left alone.
--
--   psql "$DATABASE_URL" -v cutoff='YYYY-MM-DD HH:MM:SS' \
--     -f apps/backend/prisma/data-migrations/20261230130000_liked_profile_seen_at.sql

\set ON_ERROR_STOP on

UPDATE "LikedProfile"
SET "emailedAt" = "createdAt", "seenAt" = "createdAt"
WHERE "createdAt" < :'cutoff'::timestamp;
