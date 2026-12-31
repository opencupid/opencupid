import { FastifyPluginAsync } from 'fastify'
import z from 'zod'
import { rateLimitConfig, sendError } from '../helpers'
import type {
  InboxResponse,
  InteractionContextResponse,
  InteractionEdgeResponse,
  InteractionEdgesResponse,
  InteractionStatsResponse,
  ReceivedLikesResponse,
} from '@zod/apiResponse.dto'
import { InteractionService } from '@/services/interaction.service'
import { ProfileService } from '@/services/profile.service'
import { ProfileMatchService } from '@/services/profileMatch.service'
import { mapInteractionContext } from '@/api/mappers/interaction.mappers'
import { broadcastToProfile } from '@/utils/wsUtils'
import { notifierService } from '@/services/notifier.service'
import { claimSmileNotification } from '@/services/smileNotification.service'

// Route params for ID lookups
const TargetLookupParamsSchema = z.object({
  targetId: z.string().cuid(),
})

const RATE_LIMIT_LIKE_OR_PASS = 60 // per-minute ceiling for deliberate like/pass actions

const interactionRoutes: FastifyPluginAsync = async (fastify) => {
  const service = InteractionService.getInstance()
  const profileService = ProfileService.getInstance()
  const profileMatchService = ProfileMatchService.getInstance()

  /**
   * GET /context/:targetId
   * Returns the viewer's interaction context with the target profile —
   * conversation state plus (when both sides are dating-active and mutually
   * compatible) dating state. Hidden behind a 404 when the target has blocked
   * the viewer, matching the privacy contract of GET /profiles/:id.
   * @param {string} targetId - Profile ID to read context for (CUID)
   * @returns {InteractionContextResponse}
   */
  fastify.get<{ Params: { targetId: string } }>(
    '/context/:targetId',
    {
      onRequest: [fastify.authenticate],
      config: rateLimitConfig(fastify, '1 minute', 60),
    },
    async (req, reply) => {
      const { targetId } = TargetLookupParamsSchema.parse(req.params)
      const myId = req.session.profileId

      try {
        const raw = await profileService.getInteractionContextSourceById(targetId, myId)
        if (!raw) return sendError(reply, 404, 'Profile not found')
        if (raw.blockedProfiles.length > 0) {
          return sendError(reply, 404, 'This profile does not exist')
        }

        let includeDatingContext = false
        if (raw.isDatingActive && req.session.profile.isDatingActive) {
          includeDatingContext = await profileMatchService.areProfilesMutuallyCompatible(
            myId,
            raw.id
          )
        }

        const context = mapInteractionContext(raw, includeDatingContext, myId)
        const response: InteractionContextResponse = { success: true, context }
        return reply.code(200).send(response)
      } catch (err) {
        fastify.log.error(err)
        return sendError(reply, 500, 'Failed to fetch interaction context')
      }
    }
  )

  /**
   * GET /inbox
   * Returns what the current profile's inbox lists: matches nobody has written
   * after yet, and received smiles while the profile's dating is on. Anonymous
   * smiles have no profile.
   * @returns {InboxResponse}
   */
  fastify.get(
    '/inbox',
    {
      onRequest: [fastify.authenticate],
      config: rateLimitConfig(fastify, '1 minute', 25),
    },
    async (req, reply) => {
      const { profileId, profile } = req.session

      try {
        const items = await service.getInbox(profileId, profile.isDatingActive)
        const response: InboxResponse = { success: true, items }
        return reply.code(200).send(response)
      } catch (err) {
        fastify.log.error(err)
        return sendError(reply, 500, 'Failed to fetch inbox')
      }
    }
  )

  /**
   * POST /inbox/seen
   * Records that the current profile's inbox displayed these items, so they no
   * longer light the notification dot and the daily smile email leaves them out.
   * @body {string[]} ids - Ids of the displayed items (CUID)
   * @returns {{ success: boolean }}
   */
  fastify.post(
    '/inbox/seen',
    {
      onRequest: [fastify.authenticate],
      config: rateLimitConfig(fastify, '1 minute', 30),
    },
    async (req, reply) => {
      const { ids } = z.object({ ids: z.array(z.string().cuid()) }).parse(req.body)

      try {
        await service.markInboxSeen(req.session.profileId, ids)
        return reply.code(200).send({ success: true })
      } catch (err) {
        fastify.log.error(err)
        return sendError(reply, 500, 'Failed to mark inbox items as seen')
      }
    }
  )

  /**
   * PATCH /inbox/:id/hide
   * Hides a received smile from the current profile's inbox. The sender is not
   * notified and their smile stays in place.
   * @param {string} id - The inbox item's id (CUID)
   * @returns {{ success: boolean }}
   */
  fastify.patch<{ Params: { id: string } }>(
    '/inbox/:id/hide',
    {
      onRequest: [fastify.authenticate],
      config: rateLimitConfig(fastify, '1 minute', 10),
    },
    async (req, reply) => {
      const { id } = z.object({ id: z.string().cuid() }).parse(req.params)

      try {
        const hidden = await service.hideInboxItem(req.session.profileId, id)
        if (!hidden) return sendError(reply, 404, 'Like not found')
        return reply.code(200).send({ success: true })
      } catch (err) {
        fastify.log.error(err)
        return sendError(reply, 500, 'Failed to hide like')
      }
    }
  )

  /**
   * GET /
   * Returns a dashboard summary: sent likes, matches, received likes, and new match count.
   * @returns {InteractionStatsResponse}
   */
  fastify.get(
    '/',
    {
      onRequest: [fastify.authenticate],
      config: rateLimitConfig(fastify, '1 minute', 25),
    },
    async (req, reply) => {
      const myId = req.session.profileId

      try {
        const [sent, matches, receivedLikes, newMatchesCount] = await Promise.all([
          service.getLikesSent(myId),
          service.getMatches(myId),
          service.getLikesReceived(myId),
          service.getNewMatchesCount(myId),
        ])
        const response: InteractionStatsResponse = {
          success: true,
          stats: { sent, matches, receivedLikes, newMatchesCount },
        }
        return reply.code(200).send(response)
      } catch (err) {
        fastify.log.error(err)
        return sendError(reply, 500, 'Failed to fetch interactions')
      }
    }
  )

  /**
   * POST /like/:targetId
   * Likes a profile. Creates a new like or returns existing. If mutual, triggers a match.
   * Notifies the target of every match via WebSocket and email, and of a smile via
   * WebSocket, at most once per sender in 24 hours. Smiles are emailed once a day,
   * see smileDigest.service.ts. 404 for every smile that is refused, so
   * the answer doesn't tell a block from any other reason.
   * @param {string} targetId - Profile ID to like (CUID)
   * @body {boolean} [isAnonymous=true] - Whether the like is anonymous (hidden from recipient)
   * @returns {InteractionEdgeResponse}
   */
  fastify.post<{ Params: { targetId: string } }>(
    '/like/:targetId',
    {
      onRequest: [fastify.authenticate],
      config: rateLimitConfig(fastify, '1 minute', RATE_LIMIT_LIKE_OR_PASS),
    },
    async (req, reply) => {
      const { targetId } = TargetLookupParamsSchema.parse(req.params)
      const myId = req.session.profileId
      const body = z.object({ isAnonymous: z.boolean().default(true) }).parse(req.body ?? {})

      try {
        const result = await service.like(myId, targetId, body.isAnonymous)
        if (!result) return sendError(reply, 404, 'Profile not found')

        const { isNewLike, ...likeResult } = result
        const response: InteractionEdgeResponse = { success: true, pair: likeResult }
        reply.code(200).send(response)

        if (isNewLike) {
          if (likeResult.isMatch) {
            // A match is mutual and names both people, so it carries the initiator's edge
            broadcastToProfile(fastify, targetId, {
              type: 'ws:new_match',
              payload: likeResult.from,
            })
            await notifierService.notifyProfile(targetId, 'new_match', {
              name: likeResult.from.profile.publicName,
              path: '/inbox',
            })
          } else if (await claimSmileNotification(fastify.redis, myId, targetId)) {
            // No payload: it would identify an anonymous sender
            broadcastToProfile(fastify, targetId, { type: 'ws:new_like' })
          } else {
            // Already notified: only refetch, as after the pass that took the last one back
            broadcastToProfile(fastify, targetId, { type: 'ws:update_like' })
          }
        }
      } catch (err) {
        fastify.log.error(err)
        return sendError(reply, 500, 'Failed to like profile')
      }
    }
  )

  /**
   * PATCH /like/:targetId
   * Updates the anonymity of an existing like (reveal or re-hide).
   * @param {string} targetId - Profile ID of the liked profile (CUID)
   * @body {boolean} isAnonymous - New anonymity state
   * @returns {InteractionEdgeResponse}
   */
  fastify.patch<{ Params: { targetId: string } }>(
    '/like/:targetId',
    {
      onRequest: [fastify.authenticate],
      config: rateLimitConfig(fastify, '1 minute', 10),
    },
    async (req, reply) => {
      const { targetId } = TargetLookupParamsSchema.parse(req.params)
      const myId = req.session.profileId
      const body = z.object({ isAnonymous: z.boolean() }).parse(req.body)

      try {
        const pair = await service.updateLike(myId, targetId, body)
        const response: InteractionEdgeResponse = { success: true, pair }
        reply.code(200).send(response)

        // Notify the recipient to refetch after a reveal or re-hide. No payload: it
        // would identify an anonymous sender.
        broadcastToProfile(fastify, targetId, { type: 'ws:update_like' })
      } catch (err) {
        fastify.log.error(err)
        return sendError(reply, 500, 'Failed to update like')
      }
    }
  )

  /**
   * POST /pass/:targetId
   * Records a pass on a profile and removes the like the current profile sent it,
   * if any. A like received from that profile stays. The target is only told to
   * refetch when a like was removed. 404 when the profile no longer exists.
   * @param {string} targetId - Profile ID to pass on (CUID)
   * @returns {{ success: boolean }}
   */
  fastify.post<{ Params: { targetId: string } }>(
    '/pass/:targetId',
    {
      onRequest: [fastify.authenticate],
      config: rateLimitConfig(fastify, '1 minute', RATE_LIMIT_LIKE_OR_PASS),
    },
    async (req, reply) => {
      const { targetId } = TargetLookupParamsSchema.parse(req.params)
      const myId = req.session.profileId

      try {
        const result = await service.pass(myId, targetId)
        if (!result) return sendError(reply, 404, 'Profile not found')
        reply.code(200).send({ success: true })

        // Only a removed like changes anything for the target. Any other pass stays
        // silent, so they can't learn about it.
        if (result.ownLikeRemoved) {
          broadcastToProfile(fastify, targetId, { type: 'ws:update_like' })
        }
      } catch (err) {
        fastify.log.error(err)
        return sendError(reply, 500, 'Failed to pass profile')
      }
    }
  )

  /**
   * GET /received
   * Returns all likes received by the current profile (anonymous likes show null sender).
   * @returns {ReceivedLikesResponse}
   */
  fastify.get(
    '/received',
    {
      onRequest: [fastify.authenticate],
      config: rateLimitConfig(fastify, '1 minute', 5),
    },
    async (req, reply) => {
      const myId = req.session.profileId

      try {
        const edges = await service.getLikesReceived(myId)
        const response: ReceivedLikesResponse = { success: true, edges }
        return reply.code(200).send(response)
      } catch (err) {
        fastify.log.error(err)
        return sendError(reply, 500, 'Failed to fetch received likes')
      }
    }
  )

  /**
   * POST /received/seen
   * Records that the current profile's inbox displayed these received likes, so
   * the daily smile email leaves them out.
   * @body {string[]} likeIds - Ids of the displayed likes (CUID)
   * @returns {{ success: boolean }}
   */
  fastify.post(
    '/received/seen',
    {
      onRequest: [fastify.authenticate],
      config: rateLimitConfig(fastify, '1 minute', 30),
    },
    async (req, reply) => {
      const { likeIds } = z.object({ likeIds: z.array(z.string().cuid()) }).parse(req.body)
      const myId = req.session.profileId

      try {
        await service.markInboxSeen(myId, likeIds)
        return reply.code(200).send({ success: true })
      } catch (err) {
        fastify.log.error(err)
        return sendError(reply, 500, 'Failed to mark likes as seen')
      }
    }
  )

  /**
   * PATCH /received/:likeId/hide
   * Hides a received like from the current profile's received-likes list.
   * The sender is not notified and their like stays in place.
   * @param {string} likeId - The received like's id (CUID)
   * @returns {{ success: boolean }}
   */
  fastify.patch<{ Params: { likeId: string } }>(
    '/received/:likeId/hide',
    {
      onRequest: [fastify.authenticate],
      config: rateLimitConfig(fastify, '1 minute', 10),
    },
    async (req, reply) => {
      const { likeId } = z.object({ likeId: z.string().cuid() }).parse(req.params)
      const myId = req.session.profileId

      try {
        const hidden = await service.hideInboxItem(myId, likeId)
        if (!hidden) return sendError(reply, 404, 'Like not found')
        return reply.code(200).send({ success: true })
      } catch (err) {
        fastify.log.error(err)
        return sendError(reply, 500, 'Failed to hide like')
      }
    }
  )

  /**
   * GET /sent
   * Returns all likes sent by the current profile.
   * @returns {InteractionEdgesResponse}
   */
  fastify.get(
    '/sent',
    {
      onRequest: [fastify.authenticate],
      config: rateLimitConfig(fastify, '1 minute', 5),
    },
    async (req, reply) => {
      const myId = req.session.profileId

      try {
        const edges = await service.getLikesSent(myId)
        const response: InteractionEdgesResponse = { success: true, edges }
        return reply.code(200).send(response)
      } catch (err) {
        fastify.log.error(err)
        return sendError(reply, 500, 'Failed to fetch sent likes')
      }
    }
  )

  /**
   * GET /matches
   * Returns all mutual matches (profiles that liked each other) for the current profile.
   * @returns {InteractionEdgesResponse}
   */
  fastify.get(
    '/matches',
    {
      onRequest: [fastify.authenticate],
      config: rateLimitConfig(fastify, '1 minute', 5),
    },
    async (req, reply) => {
      const myId = req.session.profileId

      try {
        const edges = await service.getMatches(myId)
        const response: InteractionEdgesResponse = { success: true, edges }
        return reply.code(200).send(response)
      } catch (err) {
        fastify.log.error(err)
        return sendError(reply, 500, 'Failed to fetch matches')
      }
    }
  )

  /**
   * POST /matches/seen
   * Records that the current profile's inbox displayed these matches, so they no
   * longer count as new.
   * @body {string[]} profileIds - Ids of the matched profiles displayed (CUID)
   * @returns {{ success: boolean }}
   */
  fastify.post(
    '/matches/seen',
    {
      onRequest: [fastify.authenticate],
      config: rateLimitConfig(fastify, '1 minute', 30),
    },
    async (req, reply) => {
      const { profileIds } = z.object({ profileIds: z.array(z.string().cuid()) }).parse(req.body)
      const myId = req.session.profileId

      try {
        await service.markMatchesSeen(myId, profileIds)
        return reply.code(200).send({ success: true })
      } catch (err) {
        fastify.log.error(err)
        return sendError(reply, 500, 'Failed to mark matches as seen')
      }
    }
  )
}

export default interactionRoutes
