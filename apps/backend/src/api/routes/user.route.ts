import { FastifyPluginAsync } from 'fastify'
import { UserService } from '@/services/user.service'
import { sendAccountDeletionEmail } from '@/services/accountDeletion.service'
import { verifyAccountDeletionToken } from '@/services/email/accountDeletionToken'
import { RefreshTokenService } from '@/services/refresh-token.service'
import { rateLimitConfig, sendError, sendForbiddenError, sendUnauthorizedError } from '../helpers'
import { validateBody } from '@/utils/zodValidate'

import type {
  GetUserSettingsResponse,
  RequestAccountDeletionResponse,
  DeleteAccountResponse,
  AccountDeletionFeedbackResponse,
  AccountDeletionFeedbackCommentResponse,
} from '@zod/apiResponse.dto'
import {
  SettingsUserSchema,
  UpdateUserLanguagePayloadSchema,
  type UpdateUserLanguagePayload,
  DeleteAccountPayloadSchema,
  type DeleteAccountPayload,
  AccountDeletionFeedbackPayloadSchema,
  type AccountDeletionFeedbackPayload,
  AccountDeletionFeedbackCommentPayloadSchema,
  type AccountDeletionFeedbackCommentPayload,
} from '@zod/user/user.dto'

const userRoutes: FastifyPluginAsync = async (fastify) => {
  const userService = UserService.getInstance()
  const refreshTokenService = new RefreshTokenService(fastify.redis)

  /**
   * GET /me
   * Returns account-level settings (email, phone, language, newsletter/push preferences).
   * @returns {GetUserSettingsResponse}
   */
  fastify.get(
    '/me',
    {
      onRequest: [fastify.authenticate],
    },
    async (req, reply) => {
      try {
        const user = await userService.getUserById(req.user.userId)

        if (!user) return sendUnauthorizedError(reply)
        const response: GetUserSettingsResponse = {
          success: true,
          user: SettingsUserSchema.parse(user),
        }
        return reply.code(200).send(response)
      } catch (error) {
        fastify.log.error({ err: error }, 'Error fetching user')
        return sendError(reply, 500, 'Failed to fetch user')
      }
    }
  )

  /**
   * PATCH /me
   * Updates the user's preferred language. Also updates the session locale.
   * @body {string} language - Language code (e.g. 'en', 'hu')
   * @returns {{ success: boolean }}
   */
  fastify.patch(
    '/me',
    {
      onRequest: [fastify.authenticate],
    },
    async (req, reply) => {
      const body = validateBody<UpdateUserLanguagePayload>(
        UpdateUserLanguagePayloadSchema,
        req,
        reply
      )
      if (!body) return

      try {
        await fastify.prisma.user.update({
          where: { id: req.user.userId },
          data: { language: body.language },
        })
        await req.updateSession({ lang: body.language })

        return reply.code(200).send({ success: true })
      } catch (error) {
        return sendError(reply, 500, 'Failed to update user language')
      }
    }
  )

  /**
   * POST /me/deletion-request
   * Emails the user a link that deletes their account when opened. Nothing is
   * deleted until then.
   * @returns {RequestAccountDeletionResponse}
   */
  fastify.post(
    '/me/deletion-request',
    {
      onRequest: [fastify.authenticate],
      config: rateLimitConfig(fastify, '1 hour', 5),
    },
    async (req, reply) => {
      try {
        await sendAccountDeletionEmail(req.user.userId)
      } catch (error) {
        fastify.log.error({ err: error }, 'Error sending account deletion email')
        return sendError(reply, 500, 'Failed to request account deletion')
      }
      const response: RequestAccountDeletionResponse = { success: true }
      return reply.code(200).send(response)
    }
  )

  /**
   * DELETE /me
   * Deletes the account and logs out every device.
   * @body {string} token - Confirmation token from the account deletion email
   * @returns {DeleteAccountResponse}
   */
  fastify.delete(
    '/me',
    {
      onRequest: [fastify.authenticate],
    },
    async (req, reply) => {
      const body = validateBody<DeleteAccountPayload>(DeleteAccountPayloadSchema, req, reply)
      if (!body) return

      // The session alone is not enough: the token proves the user received the
      // email sent by POST /me/deletion-request.
      const tokenUserId = verifyAccountDeletionToken(body.token)
      if (!tokenUserId) return sendError(reply, 400, 'Invalid or expired deletion link')
      if (tokenUserId !== req.user.userId) {
        return sendForbiddenError(reply, 'This deletion link belongs to another account')
      }

      // Deactivate first: from here on the account cannot sign in again, so a
      // failed hard delete leaves it closed rather than half-deleted and usable.
      let exists: boolean
      try {
        exists = await userService.deactivate(req.user.userId)
      } catch (error) {
        fastify.log.error({ err: error }, 'Error deactivating account')
        return sendError(reply, 500, 'Failed to close account')
      }
      // No user left means the link was opened twice: already deleted.
      if (exists) {
        try {
          await userService.deleteAccount(req.user.userId)
        } catch (error) {
          // Not surfaced to the user: the account is already deactivated.
          // Logged for administrator follow-up to finish the deletion.
          fastify.log.error(
            { err: error, userId: req.user.userId },
            'Account deletion failed after deactivation — needs admin follow-up'
          )
        }
      }
      // Log out every device, not just this one (same as an admin block; see
      // SessionService.deleteAllForUser for the remaining edge cases). Cleanup is
      // best-effort: the account is already closed, so failures must not surface
      // as 500 (which would block the frontend from running its logout/redirect
      // path).
      try {
        await refreshTokenService.deleteAllForUser(req.user.userId)
        await fastify.deleteUserSessions(req.user.userId)
        for (const socket of fastify.connections.get(req.session.profileId) ?? []) {
          socket.close()
        }
        reply.clearCookie('__media_token', { path: '/user-content/' })
      } catch (error) {
        fastify.log.warn({ err: error }, 'Post-delete session cleanup failed')
      }
      const response: DeleteAccountResponse = { success: true }
      return reply.code(200).send(response)
    }
  )

  /**
   * POST /deletion-feedback
   * Stores an exit survey answer. Unauthenticated because the session is gone by
   * the time the survey is shown; the answer is not linked to anyone. Returns
   * the answer's id so a comment can be added to it afterwards.
   */
  fastify.post(
    '/deletion-feedback',
    {
      config: rateLimitConfig(fastify, '1 hour', 5),
    },
    async (req, reply) => {
      const body = validateBody<AccountDeletionFeedbackPayload>(
        AccountDeletionFeedbackPayloadSchema,
        req,
        reply
      )
      if (!body) return

      let id: string
      try {
        id = await userService.saveAccountDeletionFeedback(body)
      } catch (error) {
        fastify.log.error({ err: error }, 'Error saving account deletion feedback')
        return sendError(reply, 500, 'Failed to save feedback')
      }
      const response: AccountDeletionFeedbackResponse = { success: true, id }
      return reply.code(200).send(response)
    }
  )

  /**
   * PATCH /deletion-feedback/:id
   * Adds the optional follow-up comment to an exit survey answer stored without
   * one. Unauthenticated like the survey itself: the id returned on creation is
   * the only handle, and a comment can be set once.
   */
  fastify.patch(
    '/deletion-feedback/:id',
    {
      config: rateLimitConfig(fastify, '1 hour', 5),
    },
    async (req, reply) => {
      const body = validateBody<AccountDeletionFeedbackCommentPayload>(
        AccountDeletionFeedbackCommentPayloadSchema,
        req,
        reply
      )
      if (!body) return

      const { id } = req.params as { id: string }
      try {
        const updated = await userService.addAccountDeletionFeedbackComment(id, body.comment)
        if (!updated) return sendError(reply, 404, 'Feedback not found')
      } catch (error) {
        fastify.log.error({ err: error }, 'Error saving account deletion feedback comment')
        return sendError(reply, 500, 'Failed to save feedback')
      }
      const response: AccountDeletionFeedbackCommentResponse = { success: true }
      return reply.code(200).send(response)
    }
  )
}

export default userRoutes
