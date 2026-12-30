import { describe, it, expect, beforeEach, vi } from 'vitest'
import userRoutes from '../../api/routes/user.route'
import { signAccountDeletionToken } from '../../services/email/accountDeletionToken'
import { MockFastify, MockReply } from '../../test-utils/fastify'

let fastify: MockFastify
let reply: MockReply
let mockUserService: any
let mockRefreshTokenService: any

vi.mock('../../services/user.service', () => ({
  UserService: { getInstance: () => mockUserService },
}))
vi.mock('../../services/refresh-token.service', () => ({
  RefreshTokenService: class {
    deleteAllForUser(...args: any[]) {
      return mockRefreshTokenService.deleteAllForUser(...args)
    }
  },
}))
const mockSendAccountDeletionEmail = vi.hoisted(() => vi.fn())
vi.mock('@/services/accountDeletion.service', () => ({
  sendAccountDeletionEmail: mockSendAccountDeletionEmail,
}))
vi.mock('@/lib/appconfig', () => ({
  appConfig: {
    ALTCHA_HMAC_KEY: 'x',
    UNSUBSCRIBE_SECRET: 'test-unsubscribe-secret',
    IMAGE_MAX_SIZE: 1000,
    FRONTEND_URL: 'http://test',
  },
}))

beforeEach(async () => {
  fastify = new MockFastify()
  fastify.prisma = { user: { update: vi.fn() } }
  fastify.deleteUserSessions = vi.fn().mockResolvedValue(undefined)
  reply = new MockReply()
  mockUserService = {
    getUserById: vi.fn(),
    deactivate: vi.fn().mockResolvedValue(true),
    deleteAccount: vi.fn(),
    saveAccountDeletionFeedback: vi.fn().mockResolvedValue('fb1'),
    addAccountDeletionFeedbackComment: vi.fn().mockResolvedValue(true),
  }
  mockRefreshTokenService = {
    deleteAllForUser: vi.fn(),
  }
  await userRoutes(fastify as any, {})
})

describe('GET /me', () => {
  it('returns user data on success', async () => {
    const handler = fastify.routes['GET /me']
    const user = {
      email: 'a@b.com',
      phonenumber: null,
      language: 'en',
      isPushNotificationEnabled: false,
    }
    mockUserService.getUserById.mockResolvedValue(user)
    const req = { user: { userId: 'u1' } }
    await handler(req as any, reply as any)
    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.user).toEqual(user)
  })

  it('returns 401 if user not found', async () => {
    const handler = fastify.routes['GET /me']
    mockUserService.getUserById.mockResolvedValue(null)
    const req = { user: { userId: 'u1' } }
    await handler(req as any, reply as any)
    expect(reply.statusCode).toBe(401)
  })
})

describe('PATCH /me', () => {
  it('returns 400 if body is invalid', async () => {
    const handler = fastify.routes['PATCH /me']
    const req = { user: { userId: 'u1' }, body: {} }
    await handler(req as any, reply as any)
    expect(reply.statusCode).toBe(400)
  })

  it('returns 400 if language is too short', async () => {
    const handler = fastify.routes['PATCH /me']
    const req = { user: { userId: 'u1' }, body: { language: 'x' } }
    await handler(req as any, reply as any)
    expect(reply.statusCode).toBe(400)
  })

  it('updates language and patches session', async () => {
    const handler = fastify.routes['PATCH /me']
    const updateSession = vi.fn()
    const req = {
      user: { userId: 'u1' },
      body: { language: 'hu' },
      updateSession,
    }
    await handler(req as any, reply as any)
    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(fastify.prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { language: 'hu' },
    })
    expect(updateSession).toHaveBeenCalledWith({ lang: 'hu' })
  })

  // appLocales is only {en, hu}; a language outside that set is normalized to
  // the fallback rather than stored as-is.
  it('normalizes an unsupported language before storing it', async () => {
    const handler = fastify.routes['PATCH /me']
    const updateSession = vi.fn()
    const req = {
      user: { userId: 'u1' },
      body: { language: 'de' },
      updateSession,
    }
    await handler(req as any, reply as any)
    expect(reply.statusCode).toBe(200)
    expect(fastify.prisma.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { language: 'en' },
    })
    expect(updateSession).toHaveBeenCalledWith({ lang: 'en' })
  })
})

describe('POST /me/deletion-request', () => {
  const request = () =>
    fastify.routes['POST /me/deletion-request']({ user: { userId: 'u1' } } as any, reply as any)

  it('emails the confirmation link and deletes nothing', async () => {
    mockSendAccountDeletionEmail.mockResolvedValue(undefined)
    await request()
    expect(mockSendAccountDeletionEmail).toHaveBeenCalledWith('u1')
    expect(mockUserService.deactivate).not.toHaveBeenCalled()
    expect(mockUserService.deleteAccount).not.toHaveBeenCalled()
    expect(reply.statusCode).toBe(200)
  })

  it('returns 500 when the email cannot be queued', async () => {
    mockSendAccountDeletionEmail.mockRejectedValue(new Error('redis down'))
    await request()
    expect(reply.statusCode).toBe(500)
  })
})

describe('DELETE /me', () => {
  it('deletes account, clears tokens and session, returns 200', async () => {
    const handler = fastify.routes['DELETE /me']
    mockUserService.deleteAccount.mockResolvedValue(undefined)
    mockRefreshTokenService.deleteAllForUser.mockResolvedValue(undefined)
    const req = {
      user: { userId: 'u1' },
      body: { token: signAccountDeletionToken('u1') },
      session: { profileId: 'p1' },
    }
    await handler(req as any, reply as any)
    expect(mockUserService.deactivate).toHaveBeenCalledWith('u1')
    expect(mockUserService.deactivate.mock.invocationCallOrder[0]).toBeLessThan(
      mockUserService.deleteAccount.mock.invocationCallOrder[0]
    )
    expect(mockUserService.deleteAccount).toHaveBeenCalledWith('u1')
    expect(mockRefreshTokenService.deleteAllForUser).toHaveBeenCalledWith('u1')
    expect(fastify.deleteUserSessions).toHaveBeenCalledWith('u1')
    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.clearedCookies.some((c) => c.name === '__media_token')).toBe(true)
  })

  it('closes the live sockets of the deleted profile only', async () => {
    const handler = fastify.routes['DELETE /me']
    const own = [{ close: vi.fn() }, { close: vi.fn() }]
    const other = { close: vi.fn() }
    fastify.connections = new Map<string, Set<unknown>>([
      ['p1', new Set(own)],
      ['p2', new Set([other])],
    ])
    const req = {
      user: { userId: 'u1' },
      body: { token: signAccountDeletionToken('u1') },
      session: { profileId: 'p1' },
    }
    await handler(req as any, reply as any)
    for (const socket of own) expect(socket.close).toHaveBeenCalled()
    expect(other.close).not.toHaveBeenCalled()
  })

  it('returns 400 if the token is missing', async () => {
    const handler = fastify.routes['DELETE /me']
    const req = { user: { userId: 'u1' }, body: {}, session: { profileId: 'p1' } }
    await handler(req as any, reply as any)
    expect(reply.statusCode).toBe(400)
    expect(mockUserService.deactivate).not.toHaveBeenCalled()
  })

  it.each([
    ['is invalid', 'garbage', 400],
    ['belongs to another user', signAccountDeletionToken('u2'), 403],
  ])('deletes nothing if the token %s', async (_name, token, status) => {
    const handler = fastify.routes['DELETE /me']
    const req = { user: { userId: 'u1' }, body: { token }, session: { profileId: 'p1' } }
    await handler(req as any, reply as any)
    expect(reply.statusCode).toBe(status)
    expect(mockUserService.deactivate).not.toHaveBeenCalled()
    expect(mockUserService.deleteAccount).not.toHaveBeenCalled()
  })

  it('cleans up the session and returns 200 if the account is already deleted', async () => {
    const handler = fastify.routes['DELETE /me']
    mockUserService.deactivate.mockResolvedValue(false)
    const logError = vi.spyOn(fastify.log, 'error')
    const req = {
      user: { userId: 'u1' },
      body: { token: signAccountDeletionToken('u1') },
      session: { profileId: 'p1' },
    }
    await handler(req as any, reply as any)
    expect(reply.statusCode).toBe(200)
    expect(mockUserService.deleteAccount).not.toHaveBeenCalled()
    expect(fastify.deleteUserSessions).toHaveBeenCalledWith('u1')
    expect(logError).not.toHaveBeenCalled()
  })

  it('returns 500 and skips deletion if deactivation throws', async () => {
    const handler = fastify.routes['DELETE /me']
    mockUserService.deactivate.mockRejectedValue(new Error('db error'))
    const req = {
      user: { userId: 'u1' },
      body: { token: signAccountDeletionToken('u1') },
      session: { profileId: 'p1' },
    }
    await handler(req as any, reply as any)
    expect(reply.statusCode).toBe(500)
    expect(mockUserService.deleteAccount).not.toHaveBeenCalled()
  })

  it('logs out and returns 200 when deletion fails after deactivation', async () => {
    const handler = fastify.routes['DELETE /me']
    mockUserService.deleteAccount.mockRejectedValue(new Error('db error'))
    mockRefreshTokenService.deleteAllForUser.mockResolvedValue(undefined)
    const logError = vi.spyOn(fastify.log, 'error')
    const req = {
      user: { userId: 'u1' },
      body: { token: signAccountDeletionToken('u1') },
      session: { profileId: 'p1' },
    }
    await handler(req as any, reply as any)
    expect(logError).toHaveBeenCalledWith(
      expect.objectContaining({ userId: 'u1' }),
      expect.stringContaining('admin follow-up')
    )
    expect(mockRefreshTokenService.deleteAllForUser).toHaveBeenCalledWith('u1')
    expect(fastify.deleteUserSessions).toHaveBeenCalledWith('u1')
    expect(reply.statusCode).toBe(200)
  })

  it('still returns 200 when post-delete cleanup throws', async () => {
    const handler = fastify.routes['DELETE /me']
    mockUserService.deleteAccount.mockResolvedValue(undefined)
    mockRefreshTokenService.deleteAllForUser.mockRejectedValue(new Error('redis down'))
    const req = {
      user: { userId: 'u1' },
      body: { token: signAccountDeletionToken('u1') },
      session: { profileId: 'p1' },
    }
    await handler(req as any, reply as any)
    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
  })
})

describe('POST /deletion-feedback', () => {
  const post = (body: unknown) =>
    fastify.routes['POST /deletion-feedback']({ body } as any, reply as any)

  it('stores a preset reason without requiring a session', async () => {
    await post({ reason: 'technical_issue' })

    expect(mockUserService.saveAccountDeletionFeedback).toHaveBeenCalledWith({
      reason: 'technical_issue',
    })
    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toEqual({ success: true, id: 'fb1' })
  })

  it('stores the trimmed comment for "other"', async () => {
    await post({ reason: 'other', comment: '  Too quiet  ' })

    expect(mockUserService.saveAccountDeletionFeedback).toHaveBeenCalledWith({
      reason: 'other',
      comment: 'Too quiet',
    })
  })

  it('drops a comment sent with a preset reason', async () => {
    await post({ reason: 'bad_experience', comment: 'ignored' })

    expect(mockUserService.saveAccountDeletionFeedback).toHaveBeenCalledWith({
      reason: 'bad_experience',
    })
  })

  it.each([
    ['an unknown reason', { reason: 'nope' }],
    ['"other" without a comment', { reason: 'other' }],
    ['"other" with a blank comment', { reason: 'other', comment: '   ' }],
    ['an oversized comment', { reason: 'other', comment: 'x'.repeat(2001) }],
  ])('rejects %s', async (_name, body) => {
    await post(body)

    expect(reply.statusCode).toBe(400)
    expect(mockUserService.saveAccountDeletionFeedback).not.toHaveBeenCalled()
  })

  it('returns 500 when saving fails', async () => {
    mockUserService.saveAccountDeletionFeedback.mockRejectedValue(new Error('db down'))

    await post({ reason: 'not_a_good_fit' })

    expect(reply.statusCode).toBe(500)
  })
})

describe('PATCH /deletion-feedback/:id', () => {
  const patch = (body: unknown) =>
    fastify.routes['PATCH /deletion-feedback/:id'](
      { params: { id: 'fb1' }, body } as any,
      reply as any
    )

  it('adds the trimmed comment to the answer without requiring a session', async () => {
    await patch({ comment: '  Upload kept failing  ' })

    expect(mockUserService.addAccountDeletionFeedbackComment).toHaveBeenCalledWith(
      'fb1',
      'Upload kept failing'
    )
    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toEqual({ success: true })
  })

  it.each([
    ['a missing comment', {}],
    ['a blank comment', { comment: '   ' }],
    ['an oversized comment', { comment: 'x'.repeat(2001) }],
  ])('rejects %s', async (_name, body) => {
    await patch(body)

    expect(reply.statusCode).toBe(400)
    expect(mockUserService.addAccountDeletionFeedbackComment).not.toHaveBeenCalled()
  })

  it('returns 404 when no commentless answer matches', async () => {
    mockUserService.addAccountDeletionFeedbackComment.mockResolvedValue(false)

    await patch({ comment: 'Too late' })

    expect(reply.statusCode).toBe(404)
  })

  it('returns 500 when saving fails', async () => {
    mockUserService.addAccountDeletionFeedbackComment.mockRejectedValue(new Error('db down'))

    await patch({ comment: 'Upload kept failing' })

    expect(reply.statusCode).toBe(500)
  })
})
