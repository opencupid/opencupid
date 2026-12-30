// apps/backend/src/plugins/bull-board.ts
import { FastifyInstance, FastifyPluginAsync } from 'fastify'
import { createBullBoard } from '@bull-board/api'
import { BullMQAdapter } from '@bull-board/api/bullMQAdapter'
import { FastifyAdapter } from '@bull-board/fastify'
import { bulkEmailQueue, emailQueue } from '../queues/emailQueue'
import { activityQueue } from '../queues/activityQueue'
import { onboardingReminderQueue } from '../queues/onboardingReminderQueue'
import { profileTrustQueue } from '../queues/profileTrustQueue'
import { nearbyDigestQueue } from '../queues/nearbyDigestQueue'
import { matchQueueQueue } from '../queues/matchQueueQueue'
import { matchQueueDigestQueue } from '../queues/matchQueueDigestQueue'
import { smileDigestQueue } from '../queues/smileDigestQueue'

const bullBoardPlugin: FastifyPluginAsync = async (fastify: FastifyInstance) => {
  // Guard: only allow requests that passed nginx mTLS admin proxy
  fastify.addHook('onRequest', async (req, reply) => {
    if (req.headers['x-admin-authenticated'] !== 'true') {
      return reply.code(403).send({ success: false, message: 'Forbidden' })
    }
  })

  const serverAdapter = new FastifyAdapter()

  createBullBoard({
    queues: [
      new BullMQAdapter(emailQueue),
      new BullMQAdapter(bulkEmailQueue),
      new BullMQAdapter(activityQueue),
      new BullMQAdapter(onboardingReminderQueue),
      new BullMQAdapter(profileTrustQueue),
      new BullMQAdapter(nearbyDigestQueue),
      new BullMQAdapter(matchQueueQueue),
      new BullMQAdapter(matchQueueDigestQueue),
      new BullMQAdapter(smileDigestQueue),
    ],
    serverAdapter,
  })

  serverAdapter.setBasePath('/bull-board')

  fastify.register(serverAdapter.registerPlugin(), { prefix: '/' })
}

export default bullBoardPlugin
