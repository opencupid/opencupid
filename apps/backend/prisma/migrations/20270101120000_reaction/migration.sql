-- Expand step: Reaction replaces LikedProfile and HiddenProfile. The rows are moved
-- by data-migrations/20270101120000_reaction.sql; a later migration drops the old
-- tables. Until then, deleting a profile must still delete its rows there.

-- CreateEnum
CREATE TYPE "ReactionKind" AS ENUM ('SMILE', 'PASS', 'NONE');

-- CreateTable
CREATE TABLE "Reaction" (
    "id" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "kind" "ReactionKind" NOT NULL,
    "isAnonymous" BOOLEAN NOT NULL DEFAULT true,
    "reactedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "matchedAt" TIMESTAMP(3),
    "notifiedAt" TIMESTAMP(3),
    "emailedAt" TIMESTAMP(3),
    "seenAt" TIMESTAMP(3),
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "Reaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Reaction_toId_kind_closedAt_idx" ON "Reaction"("toId", "kind", "closedAt");

-- CreateIndex
CREATE UNIQUE INDEX "Reaction_fromId_toId_key" ON "Reaction"("fromId", "toId");

-- AddForeignKey
ALTER TABLE "Reaction" ADD CONSTRAINT "Reaction_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Reaction" ADD CONSTRAINT "Reaction_toId_fkey" FOREIGN KEY ("toId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Recreate the foreign keys of the old tables with ON DELETE CASCADE
ALTER TABLE "LikedProfile" DROP CONSTRAINT "LikedProfile_fromId_fkey",
DROP CONSTRAINT "LikedProfile_toId_fkey",
ADD CONSTRAINT "LikedProfile_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "LikedProfile_toId_fkey" FOREIGN KEY ("toId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "HiddenProfile" DROP CONSTRAINT "HiddenProfile_fromId_fkey",
DROP CONSTRAINT "HiddenProfile_toId_fkey",
ADD CONSTRAINT "HiddenProfile_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE,
ADD CONSTRAINT "HiddenProfile_toId_fkey" FOREIGN KEY ("toId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
