import { Queue } from 'bullmq'
import { bullConnection } from '@/lib/redis'
import { logger } from '@/lib/logger'

const MATCH_QUEUE_DIGEST_CRON = '0 9 * * *' // daily at 09:00 UTC

export const matchQueueDigestQueue = new Queue('match-queue-digest', {
  connection: bullConnection,
  // A failed run has to be retried on the same day, while repeated emails are
  // still dropped as duplicates: see sendMatchQueueDigests.
  defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 5000 } },
})

/**
 * Register the repeatable match queue digest job. Not called yet: until the
 * launch, runs are started by hand from Bull Board.
 * Safe to call on every startup — BullMQ deduplicates by scheduler ID.
 */
export async function registerMatchQueueDigestJob(): Promise<void> {
  await matchQueueDigestQueue.upsertJobScheduler(
    'match-queue-digest',
    { pattern: MATCH_QUEUE_DIGEST_CRON },
    { name: 'match-queue-digest' }
  )
  logger.info({ queue: 'match-queue-digest', pattern: MATCH_QUEUE_DIGEST_CRON }, 'cron registered')
}
