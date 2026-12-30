-- AlterTable
ALTER TABLE "UserContent" ADD COLUMN     "isModerated" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "ModerationFlag" (
    "id" TEXT NOT NULL,
    "userContentId" TEXT,
    "reason" TEXT NOT NULL,
    "flaggedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "flaggedBy" TEXT NOT NULL,
    "clearedAt" TIMESTAMP(3),
    "clearedBy" TEXT,

    CONSTRAINT "ModerationFlag_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ModerationFlag_userContentId_clearedAt_idx" ON "ModerationFlag"("userContentId", "clearedAt");

-- AddForeignKey
ALTER TABLE "ModerationFlag" ADD CONSTRAINT "ModerationFlag_userContentId_fkey" FOREIGN KEY ("userContentId") REFERENCES "UserContent"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Not expressible in Prisma schema. Add each new target column to this list.
ALTER TABLE "ModerationFlag" ADD CONSTRAINT "ModerationFlag_one_target_check"
  CHECK (num_nonnulls("userContentId") = 1);

-- At most one active flag per item (partial indexes aren't expressible either).
CREATE UNIQUE INDEX "ModerationFlag_active_userContent_key"
  ON "ModerationFlag"("userContentId") WHERE "clearedAt" IS NULL;
