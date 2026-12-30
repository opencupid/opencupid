import { Queue } from 'bullmq'
import { bullConnection } from '@/lib/redis'
import { logger } from '@/lib/logger'

const SMILE_DIGEST_CRON = '0 9 * * *' // daily at 09:00 UTC

export const smileDigestQueue = new Queue('smile-digest', {
  connection: bullConnection,
  // A failed run has to be retried on the same day, while repeated emails are
  // still dropped as duplicates: see sendSmileDigests.
  defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 5000 } },
})

/**
 * Register the daily email about new smiles.
 * Safe to call on every startup — BullMQ deduplicates by scheduler ID.
 */
export async function registerSmileDigestJob(): Promise<void> {
  await smileDigestQueue.upsertJobScheduler(
    'smile-digest',
    { pattern: SMILE_DIGEST_CRON },
    { name: 'smile-digest' }
  )
  logger.info({ queue: 'smile-digest', pattern: SMILE_DIGEST_CRON }, 'cron registered')
}
