-- Contract step of 20270101120000_reaction. Stops without changing anything if a
-- smile or pass was never copied to Reaction, whose rows are only ever deleted along
-- with a profile. Then run data-migrations/20270101120000_reaction.sql first, or see
-- "Release" in docs/design/reaction-table-spec.md if Reaction already has rows.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM (
      SELECT "fromId", "toId" FROM "LikedProfile"
      UNION ALL
      SELECT "fromId", "toId" FROM "HiddenProfile"
    ) old
    WHERE NOT EXISTS (
      SELECT 1 FROM "Reaction" r
      WHERE r."fromId" = old."fromId" AND r."toId" = old."toId"
    )
  ) THEN
    RAISE EXCEPTION 'LikedProfile or HiddenProfile has rows that are missing from Reaction';
  END IF;
END $$;

-- DropTable
DROP TABLE "HiddenProfile";

-- DropTable
DROP TABLE "LikedProfile";
