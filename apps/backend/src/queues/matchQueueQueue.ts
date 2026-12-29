import { Queue } from 'bullmq'
import { bullConnection } from '@/lib/redis'
import { logger } from '@/lib/logger'

const SYNC_ALL_CRON = '30 3 * * *' // daily at 03:30, after the activity distill at 03:00
const ONE_DAY_SECS = 24 * 60 * 60
const ONE_WEEK_SECS = 7 * ONE_DAY_SECS

/** The profile to sync; without one, everyone with dating on. */
export type MatchQueueJobData = { profileId?: string }

export const matchQueueQueue = new Queue<MatchQueueJobData>('match-queue-sync', {
  connection: bullConnection,
  defaultJobOptions: {
    // A profile deleted during a full sync makes that run fail; the retry picks
    // up the profiles that are left.
    attempts: 3,
    backoff: { type: 'exponential', delay: 5000 },
    removeOnComplete: { age: ONE_DAY_SECS, count: 1000 },
    removeOnFail: { age: ONE_WEEK_SECS, count: 1000 },
  },
})

/**
 * Queues a sync of this profile's match queue entries. Call it once a change to
 * who is eligible has committed, without awaiting it: while Redis is
 * unreachable it stays pending. It never rejects, because the change is already
 * saved; a failure is logged and the nightly full sync makes up for it.
 */
export async function enqueueMatchQueueSync(profileId: string): Promise<void> {
  try {
    await matchQueueQueue.add('sync-profile', { profileId })
  } catch (err) {
    logger.error({ err, queue: 'match-queue-sync', profileId }, 'match queue sync not enqueued')
  }
}

/**
 * Register the nightly sync of every dating profile.
 * Safe to call on every startup — BullMQ deduplicates by scheduler ID.
 */
export async function registerMatchQueueSyncJob(): Promise<void> {
  await matchQueueQueue.upsertJobScheduler(
    'sync-all',
    { pattern: SYNC_ALL_CRON },
    { name: 'sync-all' }
  )
  logger.info({ queue: 'match-queue-sync', pattern: SYNC_ALL_CRON }, 'cron registered')
}
