-- CreateTable
CREATE TABLE "MatchQueueEntry" (
    "viewerId" TEXT NOT NULL,
    "candidateId" TEXT NOT NULL,
    "isEligible" BOOLEAN NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "reopenedAt" TIMESTAMP(3),
    "shownAt" TIMESTAMP(3),
    "emailedAt" TIMESTAMP(3),

    CONSTRAINT "MatchQueueEntry_pkey" PRIMARY KEY ("viewerId","candidateId")
);

-- CreateIndex
CREATE INDEX "MatchQueueEntry_viewerId_isEligible_closedAt_idx" ON "MatchQueueEntry"("viewerId", "isEligible", "closedAt");

-- CreateIndex
CREATE INDEX "MatchQueueEntry_candidateId_idx" ON "MatchQueueEntry"("candidateId");

-- AddForeignKey
ALTER TABLE "MatchQueueEntry" ADD CONSTRAINT "MatchQueueEntry_viewerId_fkey" FOREIGN KEY ("viewerId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MatchQueueEntry" ADD CONSTRAINT "MatchQueueEntry_candidateId_fkey" FOREIGN KEY ("candidateId") REFERENCES "Profile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
