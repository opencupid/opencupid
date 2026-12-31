import { describe, it, expect, beforeEach, vi } from 'vitest'
import interactionRoutes from '../../api/routes/interaction.route'
import { MockFastify, MockReply } from '../../test-utils/fastify'

let fastify: MockFastify
let reply: MockReply
let mockService: any
let redisSet: any
let mockProfileService: any
let mockProfileMatchService: any
let mockMapInteractionContext: (...args: unknown[]) => unknown

vi.mock('../../services/interaction.service', () => ({
  InteractionService: { getInstance: () => mockService },
}))
vi.mock('../../services/profile.service', () => ({
  ProfileService: { getInstance: () => mockProfileService },
}))
vi.mock('../../services/profileMatch.service', () => ({
  ProfileMatchService: { getInstance: () => mockProfileMatchService },
}))
vi.mock('../../api/mappers/interaction.mappers', () => ({
  mapInteractionContext: (...args: unknown[]) => mockMapInteractionContext(...args),
}))
vi.mock('../../utils/wsUtils', () => ({
  broadcastToProfile: vi.fn().mockReturnValue(true),
}))
vi.mock('../../services/webpush.service', () => ({
  WebPushService: class {},
}))
vi.mock('../../services/notifier.service', () => ({
  notifierService: { notifyProfile: vi.fn() },
}))
vi.mock('@/lib/appconfig', () => ({
  appConfig: {
    FRONTEND_URL: 'http://test',
  },
}))

const makeReq = (overrides: any = {}) => ({
  session: {
    profileId: 'p1',
    profile: { isDatingActive: false },
  },
  ...overrides,
})

beforeEach(async () => {
  vi.clearAllMocks()
  fastify = new MockFastify()
  reply = new MockReply()
  mockService = {
    getInbox: vi.fn(),
    getLikesSent: vi.fn().mockResolvedValue([]),
    getMatches: vi.fn().mockResolvedValue([]),
    getLikesReceived: vi.fn().mockResolvedValue([]),
    getNewMatchesCount: vi.fn().mockResolvedValue(0),
    like: vi.fn(),
    pass: vi.fn(),
    updateLike: vi.fn(),
    hideInboxItem: vi.fn(),
    markInboxSeen: vi.fn(),
    markMatchesSeen: vi.fn(),
  }
  mockProfileService = {
    getInteractionContextSourceById: vi.fn(),
  }
  mockProfileMatchService = {
    areProfilesMutuallyCompatible: vi.fn().mockResolvedValue(false),
  }
  mockMapInteractionContext = vi.fn().mockReturnValue({ stub: 'context' })
  // Redis SET NX over a plain map; expiry is not simulated.
  const keys = new Map<string, string>()
  redisSet = vi.fn(async (key: string, value: string) =>
    keys.has(key) ? null : (keys.set(key, value), 'OK')
  )
  fastify.redis = { set: redisSet }
  await interactionRoutes(fastify as any, {})
})

describe('like and pass limits', () => {
  it.each(['/like/:targetId', '/pass/:targetId'])('POST %s allows 60 per minute', async (path) => {
    const app = new MockFastify()
    const post = vi.spyOn(app, 'post')
    await interactionRoutes(app as any, {})

    const options = post.mock.calls.find(([p]) => p === path)![1]
    expect(options.config.rateLimit).toMatchObject({ max: 60, timeWindow: '1 minute' })
  })
})

describe('GET / (interaction stats)', () => {
  it('returns stats on success', async () => {
    const handler = fastify.routes['GET /']
    mockService.getLikesSent.mockResolvedValue([{ id: '1' }])
    mockService.getMatches.mockResolvedValue([{ id: '2' }])
    mockService.getLikesReceived.mockResolvedValue([
      { profile: null, isAnonymous: true, isMatch: false, createdAt: new Date().toISOString() },
    ])
    mockService.getNewMatchesCount.mockResolvedValue(2)

    await handler(makeReq(), reply as any)
    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.stats.receivedLikes).toHaveLength(1)
    expect(reply.payload.stats.newMatchesCount).toBe(2)
  })

  it('returns 500 on error', async () => {
    const handler = fastify.routes['GET /']
    mockService.getLikesSent.mockRejectedValue(new Error('fail'))

    await handler(makeReq(), reply as any)
    expect(reply.statusCode).toBe(500)
  })
})

describe('GET /inbox', () => {
  it.each([true, false])('passes on whether dating is on (%s)', async (isDatingActive) => {
    mockService.getInbox.mockResolvedValue([])
    const session = { profileId: 'p1', profile: { isDatingActive } }

    await fastify.routes['GET /inbox'](makeReq({ session }), reply as any)

    expect(mockService.getInbox).toHaveBeenCalledWith('p1', isDatingActive)
    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toEqual({ success: true, items: [] })
  })

  it('returns 500 when the service throws', async () => {
    mockService.getInbox.mockRejectedValue(new Error('db'))
    await fastify.routes['GET /inbox'](makeReq(), reply as any)
    expect(reply.statusCode).toBe(500)
  })
})

describe('POST /inbox/seen', () => {
  const ids = ['clike0000000000000000001', 'clike0000000000000000002']
  const seen = (body?: unknown) =>
    fastify.routes['POST /inbox/seen'](makeReq({ body }), reply as any)

  it('marks the given items for the session profile only, whatever the body says', async () => {
    await seen({ ids, toId: 'p2', profileId: 'p2' })
    expect(mockService.markInboxSeen).toHaveBeenCalledExactlyOnceWith('p1', ids)
    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toEqual({ success: true })
  })

  it('rejects a call that does not say which items were shown', async () => {
    await expect(seen()).rejects.toThrow()
    expect(mockService.markInboxSeen).not.toHaveBeenCalled()
  })

  it('returns 500 when the service throws', async () => {
    mockService.markInboxSeen.mockRejectedValue(new Error('db'))
    await seen({ ids })
    expect(reply.statusCode).toBe(500)
  })
})

describe('PATCH /inbox/:id/hide', () => {
  const id = 'clike0000000000000000001'
  const hide = () =>
    fastify.routes['PATCH /inbox/:id/hide'](makeReq({ params: { id } }), reply as any)

  it.each([
    { found: true, status: 200 },
    { found: false, status: 404 },
  ])('answers $status when the smile was found: $found', async ({ found, status }) => {
    mockService.hideInboxItem.mockResolvedValue(found)
    await hide()
    expect(mockService.hideInboxItem).toHaveBeenCalledWith('p1', id)
    expect(reply.statusCode).toBe(status)
  })

  it('returns 500 when the service throws', async () => {
    mockService.hideInboxItem.mockRejectedValue(new Error('db'))
    await hide()
    expect(reply.statusCode).toBe(500)
  })
})

describe('POST /like/:targetId', () => {
  it('likes a profile and returns the pair', async () => {
    const handler = fastify.routes['POST /like/:targetId']
    const pair = {
      isMatch: false,
      isNewLike: true,
      to: { profile: { id: 'p2' }, isMatch: false, createdAt: new Date().toISOString() },
      from: { profile: { id: 'p1' }, isMatch: false, createdAt: new Date().toISOString() },
    }
    mockService.like.mockResolvedValue(pair)

    const req = makeReq({ params: { targetId: 'cm000000000000000000000p2' } })
    await handler(req, reply as any)
    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    // isNewLike is stripped from the response (internal only)
    const { isNewLike: _, ...expectedPair } = pair
    expect(reply.payload.pair).toStrictEqual(expectedPair)
  })

  it('skips notifications when isNewLike is false', async () => {
    const { notifierService } = await import('../../services/notifier.service')
    const handler = fastify.routes['POST /like/:targetId']
    const pair = {
      isMatch: false,
      isNewLike: false,
      to: { profile: { id: 'p2' }, isMatch: false, createdAt: new Date().toISOString() },
      from: {
        profile: { id: 'p1', publicName: 'Alice' },
        isMatch: false,
        createdAt: new Date().toISOString(),
      },
    }
    mockService.like.mockResolvedValue(pair)

    const req = makeReq({ params: { targetId: 'cm000000000000000000000p2' } })
    await handler(req, reply as any)
    expect(reply.statusCode).toBe(200)
    expect(notifierService.notifyProfile).not.toHaveBeenCalled()
  })

  it.each([true, false])(
    'broadcasts ws:new_like without a payload when isAnonymous is %s',
    async (isAnonymous) => {
      const { broadcastToProfile } = await import('../../utils/wsUtils')
      const handler = fastify.routes['POST /like/:targetId']
      mockService.like.mockResolvedValue({
        isMatch: false,
        isNewLike: true,
        to: { profile: { id: 'p2' }, isMatch: false },
        from: { profile: { id: 'p1', publicName: 'Alice' }, isMatch: false, isAnonymous },
      })

      await handler(makeReq({ params: { targetId: 'cm000000000000000000000p2' } }), reply as any)

      expect(broadcastToProfile).toHaveBeenCalledWith(fastify, 'cm000000000000000000000p2', {
        type: 'ws:new_like',
      })
    }
  )

  it('broadcasts ws:new_match with the sender edge on a match', async () => {
    const { broadcastToProfile } = await import('../../utils/wsUtils')
    const handler = fastify.routes['POST /like/:targetId']
    const from = { profile: { id: 'p1', publicName: 'Alice' }, isMatch: true }
    mockService.like.mockResolvedValue({
      isMatch: true,
      isNewLike: true,
      to: { profile: { id: 'p2' }, isMatch: true },
      from,
    })

    await handler(makeReq({ params: { targetId: 'cm000000000000000000000p2' } }), reply as any)

    expect(broadcastToProfile).toHaveBeenCalledWith(fastify, 'cm000000000000000000000p2', {
      type: 'ws:new_match',
      payload: from,
    })
  })

  it('returns 500 on error', async () => {
    const handler = fastify.routes['POST /like/:targetId']
    mockService.like.mockRejectedValue(new Error('fail'))

    const req = makeReq({ params: { targetId: 'cm000000000000000000000p2' } })
    await handler(req, reply as any)
    expect(reply.statusCode).toBe(500)
  })
})

describe('POST /like/:targetId, refused', () => {
  it('answers 404 and tells the target nothing', async () => {
    const { broadcastToProfile } = await import('../../utils/wsUtils')
    const { notifierService } = await import('../../services/notifier.service')
    mockService.like.mockResolvedValue(null)

    await fastify.routes['POST /like/:targetId'](
      makeReq({ params: { targetId: 'cm000000000000000000000p2' } }),
      reply as any
    )

    expect(reply.statusCode).toBe(404)
    expect(reply.payload).toEqual({ success: false, message: 'Profile not found' })
    expect(broadcastToProfile).not.toHaveBeenCalled()
    expect(notifierService.notifyProfile).not.toHaveBeenCalled()
    expect(redisSet).not.toHaveBeenCalled()
  })
})

describe('POST /like/:targetId, repeated after a pass', () => {
  const ALICE = 'cm000000000000000000alice'
  const BOB = 'cm00000000000000000000bob'
  const CAROL = 'cm000000000000000000carol'

  /** A new smile, as the service reports it after each take-back. */
  async function smile(from: string, to: string, { isMatch = false, isAnonymous = true } = {}) {
    mockService.like.mockResolvedValue({
      isMatch,
      isNewLike: true,
      to: { profile: { id: to }, isMatch },
      from: { profile: { id: from, publicName: 'Alice' }, isMatch, isAnonymous },
    })
    reply = new MockReply()
    await fastify.routes['POST /like/:targetId'](
      makeReq({
        session: { profileId: from, profile: { isDatingActive: true } },
        params: { targetId: to },
        body: { isAnonymous },
      }),
      reply as any
    )
    expect(reply.statusCode).toBe(200)
  }

  /** What the target was sent: live update types and emails, in order. */
  async function sent() {
    const { broadcastToProfile } = await import('../../utils/wsUtils')
    const { notifierService } = await import('../../services/notifier.service')
    return {
      live: vi.mocked(broadcastToProfile).mock.calls.map(([, to, message]) => [to, message]),
      emails: vi.mocked(notifierService.notifyProfile).mock.calls.map(([to, type]) => [to, type]),
    }
  }

  it('notifies once, live only; later smiles only refresh the received list', async () => {
    await smile(ALICE, BOB)
    await smile(ALICE, BOB)
    await smile(ALICE, BOB, { isAnonymous: false })

    expect(await sent()).toEqual({
      live: [
        [BOB, { type: 'ws:new_like' }],
        [BOB, { type: 'ws:update_like' }],
        [BOB, { type: 'ws:update_like' }],
      ],
      emails: [],
    })
  })

  it('counts each sender and recipient apart', async () => {
    await smile(ALICE, BOB)
    await smile(CAROL, BOB)
    await smile(ALICE, CAROL)
    await smile(BOB, ALICE)

    expect((await sent()).live).toEqual([
      [BOB, { type: 'ws:new_like' }],
      [BOB, { type: 'ws:new_like' }],
      [CAROL, { type: 'ws:new_like' }],
      [ALICE, { type: 'ws:new_like' }],
    ])
  })

  it('always notifies of a match', async () => {
    await smile(ALICE, BOB)
    await smile(ALICE, BOB, { isMatch: true })
    await smile(ALICE, BOB, { isMatch: true })

    expect((await sent()).emails).toEqual([
      [BOB, 'new_match'],
      [BOB, 'new_match'],
    ])
  })
})

describe('PATCH /like/:targetId', () => {
  it('updates the isAnonymous flag', async () => {
    const handler = fastify.routes['PATCH /like/:targetId']
    const pair = {
      isMatch: false,
      to: {
        profile: { id: 'p2' },
        isMatch: false,
        isAnonymous: false,
        createdAt: new Date().toISOString(),
      },
      from: {
        profile: { id: 'p1' },
        isMatch: false,
        isAnonymous: false,
        createdAt: new Date().toISOString(),
      },
    }
    mockService.updateLike.mockResolvedValue(pair)

    const req = makeReq({
      params: { targetId: 'cm000000000000000000000p2' },
      body: { isAnonymous: false },
    })
    await handler(req, reply as any)
    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.pair).toStrictEqual(pair)
    expect(mockService.updateLike).toHaveBeenCalledWith('p1', 'cm000000000000000000000p2', {
      isAnonymous: false,
    })
  })

  it.each([true, false])(
    'broadcasts ws:update_like without a payload when isAnonymous changes to %s',
    async (isAnonymous) => {
      const { broadcastToProfile } = await import('../../utils/wsUtils')
      const handler = fastify.routes['PATCH /like/:targetId']
      mockService.updateLike.mockResolvedValue({
        isMatch: false,
        to: { profile: { id: 'p2' }, isMatch: false, isAnonymous },
        from: { profile: { id: 'p1' }, isMatch: false, isAnonymous },
      })

      await handler(
        makeReq({ params: { targetId: 'cm000000000000000000000p2' }, body: { isAnonymous } }),
        reply as any
      )

      expect(broadcastToProfile).toHaveBeenCalledWith(fastify, 'cm000000000000000000000p2', {
        type: 'ws:update_like',
      })
    }
  )

  it('returns 500 on error', async () => {
    const handler = fastify.routes['PATCH /like/:targetId']
    mockService.updateLike.mockRejectedValue(new Error('fail'))

    const req = makeReq({
      params: { targetId: 'cm000000000000000000000p2' },
      body: { isAnonymous: true },
    })
    await handler(req, reply as any)
    expect(reply.statusCode).toBe(500)
  })
})

describe('POST /pass/:targetId', () => {
  it('passes a profile', async () => {
    const handler = fastify.routes['POST /pass/:targetId']
    mockService.pass.mockResolvedValue({ ownLikeRemoved: false })

    const req = makeReq({ params: { targetId: 'cm000000000000000000000p2' } })
    await handler(req, reply as any)
    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
  })

  it('sends the target nothing when no smile was removed', async () => {
    const { broadcastToProfile } = await import('../../utils/wsUtils')
    const handler = fastify.routes['POST /pass/:targetId']
    mockService.pass.mockResolvedValue({ ownLikeRemoved: false })

    const req = makeReq({ params: { targetId: 'cm000000000000000000000p2' } })
    await handler(req, reply as any)

    expect(reply.statusCode).toBe(200)
    expect(broadcastToProfile).not.toHaveBeenCalled()
  })

  it('sends ws:update_like when the own smile was removed', async () => {
    const { broadcastToProfile } = await import('../../utils/wsUtils')
    const handler = fastify.routes['POST /pass/:targetId']
    mockService.pass.mockResolvedValue({ ownLikeRemoved: true })

    const req = makeReq({ params: { targetId: 'cm000000000000000000000p2' } })
    await handler(req, reply as any)

    expect(broadcastToProfile).toHaveBeenCalledTimes(1)
    expect(broadcastToProfile).toHaveBeenCalledWith(fastify, 'cm000000000000000000000p2', {
      type: 'ws:update_like',
    })
  })

  it('returns 500 on error', async () => {
    const handler = fastify.routes['POST /pass/:targetId']
    mockService.pass.mockRejectedValue(new Error('fail'))

    const req = makeReq({ params: { targetId: 'cm000000000000000000000p2' } })
    await handler(req, reply as any)
    expect(reply.statusCode).toBe(500)
  })
})

describe('POST /pass/:targetId, refused', () => {
  it('answers 404 when the person no longer exists', async () => {
    const { broadcastToProfile } = await import('../../utils/wsUtils')
    mockService.pass.mockResolvedValue(null)

    await fastify.routes['POST /pass/:targetId'](
      makeReq({ params: { targetId: 'cm000000000000000000000p2' } }),
      reply as any
    )

    expect(reply.statusCode).toBe(404)
    expect(broadcastToProfile).not.toHaveBeenCalled()
  })
})

describe('GET /received', () => {
  it('returns received likes', async () => {
    const handler = fastify.routes['GET /received']
    const edges = [
      { profile: null, isAnonymous: true, isMatch: false, createdAt: new Date().toISOString() },
    ]
    mockService.getLikesReceived.mockResolvedValue(edges)

    await handler(makeReq(), reply as any)
    expect(reply.statusCode).toBe(200)
    expect(reply.payload.edges).toBe(edges)
  })
})

describe('PATCH /received/:likeId/hide', () => {
  const likeId = 'clike0000000000000000001'

  it('hides a like the caller received', async () => {
    const handler = fastify.routes['PATCH /received/:likeId/hide']
    mockService.hideInboxItem.mockResolvedValue(true)

    await handler(makeReq({ params: { likeId } }), reply as any)

    expect(mockService.hideInboxItem).toHaveBeenCalledWith('p1', likeId)
    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toEqual({ success: true })
  })

  it('returns 404 when the caller did not receive that like', async () => {
    const handler = fastify.routes['PATCH /received/:likeId/hide']
    mockService.hideInboxItem.mockResolvedValue(false)

    await handler(makeReq({ params: { likeId } }), reply as any)

    expect(reply.statusCode).toBe(404)
  })

  it('returns 500 when the service throws', async () => {
    const handler = fastify.routes['PATCH /received/:likeId/hide']
    mockService.hideInboxItem.mockRejectedValue(new Error('db'))

    await handler(makeReq({ params: { likeId } }), reply as any)

    expect(reply.statusCode).toBe(500)
  })
})

describe('POST /received/seen', () => {
  const likeIds = ['clike0000000000000000001', 'clike0000000000000000002']
  const seen = (body?: unknown) =>
    fastify.routes['POST /received/seen'](
      makeReq({ session: { profileId: 'p1' }, body }),
      reply as any
    )

  it('marks the given likes for the session profile only, whatever the body says', async () => {
    await seen({ likeIds, toId: 'p2', profileId: 'p2' })

    expect(mockService.markInboxSeen).toHaveBeenCalledExactlyOnceWith('p1', likeIds)
    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toEqual({ success: true })
  })

  it('rejects a call that does not say which likes were shown', async () => {
    await expect(seen()).rejects.toThrow()
    expect(mockService.markInboxSeen).not.toHaveBeenCalled()
  })

  it('returns 500 when the service throws', async () => {
    mockService.markInboxSeen.mockRejectedValue(new Error('db'))

    await seen({ likeIds })

    expect(reply.statusCode).toBe(500)
  })
})

describe('GET /sent', () => {
  it('returns sent likes', async () => {
    const handler = fastify.routes['GET /sent']
    const edges = [{ profile: { id: 'p2' }, isMatch: false }]
    mockService.getLikesSent.mockResolvedValue(edges)

    await handler(makeReq(), reply as any)
    expect(reply.statusCode).toBe(200)
    expect(reply.payload.edges).toBe(edges)
  })
})

describe('GET /matches', () => {
  it('returns matches', async () => {
    const handler = fastify.routes['GET /matches']
    const edges = [{ profile: { id: 'p2' }, isMatch: true }]
    mockService.getMatches.mockResolvedValue(edges)

    await handler(makeReq(), reply as any)
    expect(reply.statusCode).toBe(200)
    expect(reply.payload.edges).toBe(edges)
  })
})

describe('GET /context/:targetId', () => {
  const targetId = 'cm000000000000000000000p2'

  it('returns the mapped interaction context on success', async () => {
    const handler = fastify.routes['GET /context/:targetId']
    const raw = { id: 'p2', isDatingActive: false, blockedProfiles: [] }
    mockProfileService.getInteractionContextSourceById.mockResolvedValue(raw)
    mockMapInteractionContext = vi.fn().mockReturnValue({ canMessage: true })

    await handler(makeReq({ params: { targetId } }), reply as any)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toStrictEqual({ success: true, context: { canMessage: true } })
    expect(mockProfileService.getInteractionContextSourceById).toHaveBeenCalledWith(targetId, 'p1')
    expect(mockMapInteractionContext).toHaveBeenCalledWith(raw, false, 'p1')
  })

  it('checks mutual compatibility when both sides are dating-active', async () => {
    const handler = fastify.routes['GET /context/:targetId']
    const raw = { id: 'p2', isDatingActive: true, blockedProfiles: [] }
    mockProfileService.getInteractionContextSourceById.mockResolvedValue(raw)
    mockProfileMatchService.areProfilesMutuallyCompatible.mockResolvedValue(true)

    const req = makeReq({
      params: { targetId },
      session: { profileId: 'p1', profile: { isDatingActive: true } },
    })
    await handler(req, reply as any)

    expect(reply.statusCode).toBe(200)
    expect(mockProfileMatchService.areProfilesMutuallyCompatible).toHaveBeenCalledWith('p1', 'p2')
    expect(mockMapInteractionContext).toHaveBeenCalledWith(raw, true, 'p1')
  })

  it('returns 404 when the target profile does not exist', async () => {
    const handler = fastify.routes['GET /context/:targetId']
    mockProfileService.getInteractionContextSourceById.mockResolvedValue(null)

    await handler(makeReq({ params: { targetId } }), reply as any)

    expect(reply.statusCode).toBe(404)
    expect(reply.payload.success).toBe(false)
  })

  it('returns 404 when the target has blocked the viewer (privacy)', async () => {
    const handler = fastify.routes['GET /context/:targetId']
    mockProfileService.getInteractionContextSourceById.mockResolvedValue({
      id: 'p2',
      isDatingActive: false,
      blockedProfiles: [{ id: 'p1' }],
    })

    await handler(makeReq({ params: { targetId } }), reply as any)

    expect(reply.statusCode).toBe(404)
    expect(reply.payload.success).toBe(false)
    expect(mockMapInteractionContext).not.toHaveBeenCalled()
  })

  it('returns 500 on service error', async () => {
    const handler = fastify.routes['GET /context/:targetId']
    mockProfileService.getInteractionContextSourceById.mockRejectedValue(new Error('boom'))

    await handler(makeReq({ params: { targetId } }), reply as any)

    expect(reply.statusCode).toBe(500)
  })
})

describe('POST /matches/seen', () => {
  const profileIds = ['cprof0000000000000000001', 'cprof0000000000000000002']
  const shown = (body?: unknown) =>
    fastify.routes['POST /matches/seen'](
      makeReq({ session: { profileId: 'p1' }, body }),
      reply as any
    )

  it('marks the given matches for the session profile only, whatever the body says', async () => {
    await shown({ profileIds, fromId: 'p2', profileId: 'p2' })

    expect(mockService.markMatchesSeen).toHaveBeenCalledExactlyOnceWith('p1', profileIds)
    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toEqual({ success: true })
  })

  it('rejects a call that does not say which matches were shown', async () => {
    await expect(shown()).rejects.toThrow()
    expect(mockService.markMatchesSeen).not.toHaveBeenCalled()
  })

  it('returns 500 when the service throws', async () => {
    mockService.markMatchesSeen.mockRejectedValue(new Error('db'))

    await shown({ profileIds })

    expect(reply.statusCode).toBe(500)
  })
})
