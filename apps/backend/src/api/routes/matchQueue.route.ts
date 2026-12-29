import { FastifyPluginAsync } from 'fastify'
import { z } from 'zod'
import { rateLimitConfig, sendError, sendForbiddenError } from '../helpers'
import { getQueue, hasNew, markShown } from '@/services/matchQueue.service'
import { ProfileService } from '@/services/profile.service'
import type { MatchQueueResponse, MatchQueueStatusResponse } from '@zod/apiResponse.dto'

const ProfileParamsSchema = z.object({
  profileId: z.string().cuid(),
})

const RATE_LIMIT_READ = 25
const RATE_LIMIT_SHOWN = 60 // keeps up with the smile and pass limits

const matchQueueRoutes: FastifyPluginAsync = async (fastify) => {
  /** Not from the session: that keeps the old value when dating is switched on another device. */
  async function isDatingActive(profileId: string): Promise<boolean> {
    const profile = await ProfileService.getInstance().getProfileById(profileId)
    return profile?.isDatingActive === true
  }

  /**
   * GET /
   * Returns the people the viewer can smile at or pass on, best first.
   * 403 when the viewer's dating is off.
   * @returns {MatchQueueResponse}
   */
  fastify.get(
    '/',
    {
      onRequest: [fastify.authenticate],
      config: rateLimitConfig(fastify, '1 minute', RATE_LIMIT_READ),
    },
    async (req, reply) => {
      try {
        if (!(await isDatingActive(req.session.profileId))) return sendForbiddenError(reply)

        const items = await getQueue(req.session.profileId, req.session.lang)
        const response: MatchQueueResponse = { success: true, items }
        return reply.code(200).send(response)
      } catch (err) {
        fastify.log.error(err)
        return sendError(reply, 500, 'Failed to fetch match queue')
      }
    }
  )

  /**
   * GET /status
   * Returns whether the queue has anyone the viewer hasn't been shown yet.
   * 403 when the viewer's dating is off.
   * @returns {MatchQueueStatusResponse}
   */
  fastify.get(
    '/status',
    {
      onRequest: [fastify.authenticate],
      config: rateLimitConfig(fastify, '1 minute', RATE_LIMIT_READ),
    },
    async (req, reply) => {
      try {
        if (!(await isDatingActive(req.session.profileId))) return sendForbiddenError(reply)

        const response: MatchQueueStatusResponse = {
          success: true,
          hasNew: await hasNew(req.session.profileId),
        }
        return reply.code(200).send(response)
      } catch (err) {
        fastify.log.error(err)
        return sendError(reply, 500, 'Failed to fetch match queue status')
      }
    }
  )

  /**
   * POST /:profileId/shown
   * Records that the viewer has seen this person's card. The response is the
   * same whether or not they are in the viewer's queue.
   * @param {string} profileId - The candidate's profile ID (CUID)
   * @returns {{ success: boolean }}
   */
  fastify.post<{ Params: { profileId: string } }>(
    '/:profileId/shown',
    {
      onRequest: [fastify.authenticate],
      config: rateLimitConfig(fastify, '1 minute', RATE_LIMIT_SHOWN),
    },
    async (req, reply) => {
      const { profileId } = ProfileParamsSchema.parse(req.params)

      try {
        await markShown(req.session.profileId, profileId)
        return reply.code(200).send({ success: true })
      } catch (err) {
        fastify.log.error(err)
        return sendError(reply, 500, 'Failed to mark profile as shown')
      }
    }
  )
}

export default matchQueueRoutes
