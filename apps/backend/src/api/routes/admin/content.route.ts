import type { FastifyPluginAsync } from 'fastify'
import {
  AdminContentQuerySchema,
  BlockContentPayloadSchema,
  type AdminContentItem,
  type BlockContentPayload,
} from '@zod/admin/content.dto'
import { ContentParamsSchema } from '@zod/userContent/userContent.dto'
import { UserContentService, type ModerationContentRow } from '@/services/userContent.service'
import { ModerationService } from '@/services/moderation.service'
import { ClusterService } from '@/services/cluster.service'
import { toPublicImage } from '@/api/mappers/image.mappers'
import { validateBody } from '@/utils/zodValidate'
import { sendError } from '../../helpers'

const ADMIN_ACTOR = 'admin:manual'

function mapAdminContentItem(row: ModerationContentRow): AdminContentItem {
  return {
    id: row.id,
    kind: row.kind,
    content: row.content,
    createdAt: row.createdAt,
    isVisible: row.isVisible,
    postedBy: row.postedBy,
    images: row.images.map((j, position) => toPublicImage(j.image, position)),
    event: row.event,
    community: row.community,
    moderation: row.moderationFlags[0] ?? null,
  }
}

/** Lists user content for the admin Moderation page, and blocks or unblocks it. */
const adminContentRoutes: FastifyPluginAsync = async (fastify) => {
  const content = UserContentService.getInstance()
  const moderation = ModerationService.getInstance()
  const cluster = ClusterService.getInstance()

  /**
   * GET /?kind=&status=&cursor=&pageSize=
   * Every item not deleted, newest first, including ones their author has hidden.
   * @returns {{ success, items: AdminContentItem[], total, nextCursor }} nextCursor is
   *   null on the last page
   */
  fastify.get('/', async (req, reply) => {
    const query = AdminContentQuerySchema.safeParse(req.query)
    if (!query.success) return sendError(reply, 400, 'Invalid query parameters')
    try {
      const { rows, total, nextCursor } = await content.listForModeration(query.data)
      return reply
        .code(200)
        .send({ success: true, items: rows.map(mapAdminContentItem), total, nextCursor })
    } catch (err) {
      fastify.log.error({ err }, 'Error listing content for moderation')
      return sendError(reply, 500, 'Failed to list content')
    }
  })

  /**
   * POST /:id/block
   * Hides the item from everyone but its author, who sees the reason and can't
   * change the item until it is unblocked.
   * @body {string} reason - 1-1000 characters after trimming
   * @returns {{ success }} 200, 404 when missing or deleted, 409 when already blocked
   */
  fastify.post('/:id/block', async (req, reply) => {
    const params = ContentParamsSchema.safeParse(req.params)
    if (!params.success) return sendError(reply, 400, 'Invalid content id')
    const data = validateBody<BlockContentPayload>(BlockContentPayloadSchema, req, reply)
    if (!data) return
    const { id } = params.data
    try {
      if (!(await content.existsNotDeleted(id))) return sendError(reply, 404, 'Content not found')
      const result = await moderation.flag({ userContentId: id }, data.reason, ADMIN_ACTOR)
      if (result === 'already_flagged') return sendError(reply, 409, 'Content is already blocked')
      cluster.evictAll()
      return reply.code(200).send({ success: true })
    } catch (err) {
      fastify.log.error({ err }, 'Error blocking content')
      return sendError(reply, 500, 'Failed to block content')
    }
  })

  /**
   * POST /:id/unblock
   * Lifts the block. The author's own visibility setting applies again.
   * @returns {{ success }} 200, 404 when missing or deleted, 409 when not blocked
   */
  fastify.post('/:id/unblock', async (req, reply) => {
    const params = ContentParamsSchema.safeParse(req.params)
    if (!params.success) return sendError(reply, 400, 'Invalid content id')
    const { id } = params.data
    try {
      if (!(await content.existsNotDeleted(id))) return sendError(reply, 404, 'Content not found')
      const result = await moderation.clear({ userContentId: id }, ADMIN_ACTOR)
      if (result === 'not_flagged') return sendError(reply, 409, 'Content is not blocked')
      cluster.evictAll()
      return reply.code(200).send({ success: true })
    } catch (err) {
      fastify.log.error({ err }, 'Error unblocking content')
      return sendError(reply, 500, 'Failed to unblock content')
    }
  })
}

export default adminContentRoutes
