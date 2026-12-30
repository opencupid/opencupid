import Sentry from '@/lib/sentry' // keep this at the top

import Fastify from 'fastify'
import { appConfig } from '@/lib/appconfig'
import { logger } from '@/lib/logger'

import { registerWorkers } from './registerWorkers'
import { registerDistillJob } from './queues/activityQueue'
import { registerOnboardingReminderJob } from './queues/onboardingReminderQueue'
import { registerProfileTrustJobs } from './queues/profileTrustQueue'
import { registerMatchQueueSyncJob } from './queues/matchQueueQueue'
import { registerSmileDigestJob } from './queues/smileDigestQueue'
// The weekly digest stays off until a test cohort run checks out; send to
// chosen profiles from Bull Board with { "profileIds": [...] } meanwhile.
// import { registerNearbyDigestJob } from './queues/nearbyDigestQueue'

async function main() {
  const app = Fastify({
    trustProxy: true,
    disableRequestLogging: true,
    loggerInstance: logger,
  })

  app.log.info(`🚀 Starting worker, version ${__APP_VERSION__}`)

  // Bull-board UI, served on the admin domain behind Traefik (mTLS terminated there).
  app.register(import('./plugins/bull-board'), { prefix: '/bull-board' })

  // Wire Worker instances for every queue. Graceful shutdown installed inside.
  registerWorkers()

  // Upsert the cron schedulers. Idempotent — safe to call on every boot.
  await Promise.all([
    registerDistillJob(),
    registerOnboardingReminderJob(),
    registerProfileTrustJobs(),
    registerMatchQueueSyncJob(),
    registerSmileDigestJob(),
    // registerNearbyDigestJob(),
  ])

  app.listen({ port: appConfig.WORKER_PORT, host: '0.0.0.0' }, (err) => {
    if (err) {
      app.log.error(err)
      process.exit(1)
    }
  })
}

main().catch((err) => {
  console.error(err)
  Sentry.captureException(err)
  process.exit(1)
})
