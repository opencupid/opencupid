import { Worker, type Job } from 'bullmq'
import Sentry from '@/lib/sentry'
import { bullConnection } from '@/lib/redis'
import { logger } from '@/lib/logger'
import { emailService } from '@/services/email/emailSender.service'
import type { EmailPayload } from '@/services/email/types'
import { processEmailJob } from '@/workers/emailWorker.processor'
import { processActivityDistillJob } from '@/workers/activityWorker'
import {
  processOnboardingReminderJob,
  type OnboardingReminderJobData,
} from '@/workers/onboardingReminderWorker'
import { processProfileTrustJob } from '@/workers/profileTrustWorker'
import { processNearbyDigestJob, type NearbyDigestJobData } from '@/workers/nearbyDigestWorker'
import { processMatchQueueSyncJob } from '@/workers/matchQueueWorker'
import {
  processMatchQueueDigestJob,
  type MatchQueueDigestJobData,
} from '@/workers/matchQueueDigestWorker'
import { processSmileDigestJob } from '@/workers/smileDigestWorker'
import type { ProfileTrustJobData } from '@/queues/profileTrustQueue'
import type { MatchQueueJobData } from '@/queues/matchQueueQueue'

/** One bulk email per 15 s keeps reminder and digest runs under the SMTP provider's rate limit. */
export const BULK_EMAIL_INTERVAL_MS = 15_000

export function registerWorkers(): Worker[] {
  const connection = bullConnection
  const sendEmail = async (job: Job<EmailPayload>) => {
    await processEmailJob(job.data, emailService)
  }

  const workers: Worker[] = [
    new Worker<EmailPayload>('emails', sendEmail, { connection }),

    new Worker<EmailPayload>('emails-bulk', sendEmail, {
      connection,
      limiter: { max: 1, duration: BULK_EMAIL_INTERVAL_MS },
    }),

    new Worker(
      'activity-distill',
      async () => {
        await processActivityDistillJob()
      },
      { connection }
    ),

    new Worker<OnboardingReminderJobData>(
      'onboarding-reminder',
      async (job: Job<OnboardingReminderJobData>) => {
        await processOnboardingReminderJob(job)
      },
      { connection }
    ),

    new Worker<NearbyDigestJobData>(
      'nearby-digest',
      async (job: Job<NearbyDigestJobData>) => {
        await processNearbyDigestJob(job)
      },
      { connection }
    ),

    new Worker<ProfileTrustJobData>(
      'profile-trust',
      async (job: Job<ProfileTrustJobData>) => {
        await processProfileTrustJob(job)
      },
      { connection }
    ),

    new Worker<MatchQueueJobData>(
      'match-queue-sync',
      async (job: Job<MatchQueueJobData>) => {
        await processMatchQueueSyncJob(job)
      },
      { connection }
    ),

    new Worker<MatchQueueDigestJobData>(
      'match-queue-digest',
      async (job: Job<MatchQueueDigestJobData>) => {
        await processMatchQueueDigestJob(job)
      },
      { connection }
    ),

    new Worker(
      'smile-digest',
      async (job: Job) => {
        await processSmileDigestJob(job)
      },
      { connection }
    ),
  ]

  for (const w of workers) {
    w.on('completed', (job) => {
      const ms = job.processedOn ? Date.now() - job.processedOn : undefined
      logger.info({ queue: w.name, jobId: job.id, name: job.name, ms }, 'job completed')
    })
    w.on('failed', (job, err) => {
      logger.warn({ queue: w.name, jobId: job?.id }, 'job failed')
      Sentry.captureException(err, {
        tags: { queue: w.name, jobName: job?.name },
        extra: { jobId: job?.id, attemptsMade: job?.attemptsMade },
      })
    })
    w.on('error', (err) => {
      Sentry.captureException(err, { tags: { queue: w.name } })
    })
  }

  logger.info({ queues: workers.map((w) => w.name) }, 'workers registered')

  const shutdown = async (signal: NodeJS.Signals) => {
    logger.info({ signal }, 'draining workers')
    const results = await Promise.allSettled(workers.map((w) => w.close()))
    const drained = results.filter((r) => r.status === 'fulfilled').length
    const failed = results.length - drained
    logger.info({ drained, failed, total: workers.length }, 'workers drained')
    process.exit(failed > 0 ? 1 : 0)
  }
  process.once('SIGTERM', shutdown)
  process.once('SIGINT', shutdown)

  return workers
}
