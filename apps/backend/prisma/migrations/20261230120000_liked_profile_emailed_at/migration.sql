-- AlterTable
ALTER TABLE "LikedProfile" ADD COLUMN     "emailedAt" TIMESTAMP(3);

-- Until now every smile was emailed as it was sent, so the daily email must not repeat them.
UPDATE "LikedProfile" SET "emailedAt" = "createdAt";
