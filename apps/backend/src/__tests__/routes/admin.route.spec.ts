import { describe, it, expect, beforeEach, vi, afterEach } from 'vitest'

const mockPrisma = vi.hoisted(() => {
  const mock: any = {
    user: {
      count: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      groupBy: vi.fn(),
    },
    profile: {
      count: vi.fn(),
      findFirst: vi.fn().mockResolvedValue({ id: 'releasable' }),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      groupBy: vi.fn(),
      update: vi.fn(),
    },
    profileActivitySummary: {
      groupBy: vi.fn(),
    },
    accountDeletionFeedback: {
      findMany: vi.fn(),
      count: vi.fn(),
      groupBy: vi.fn(),
    },
    profileTrustFlag: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    conversation: {
      findMany: vi.fn().mockResolvedValue([]),
      count: vi.fn(),
    },
    conversationParticipant: {
      count: vi.fn(),
    },
    message: {
      count: vi.fn(),
    },
    likedProfile: {
      count: vi.fn(),
    },
    tag: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      count: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      updateMany: vi.fn(),
    },
    tagTranslation: {
      findMany: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    messageTemplate: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
    $executeRawUnsafe: vi.fn(),
    $queryRaw: vi.fn(),
    $transaction: vi.fn(),
  }
  // $transaction passes the same mock as the tx argument
  mock.$transaction.mockImplementation((fn: any) => fn(mock))
  return mock
})

vi.mock('@/lib/prisma', () => ({
  prisma: mockPrisma,
}))

const mockAppConfig = vi.hoisted(() => ({
  DEEPL_API_KEY: 'test-deepl-key',
  ADMIN_PROFILE_ID: 'sys-sender',
  MEDIA_URL_BASE: 'https://media.example.org',
}))

vi.mock('@/lib/appconfig', () => ({
  appConfig: mockAppConfig,
}))

// ProfileTrustService emails released conversations; keep email out of route tests.
vi.mock('@/services/notifier.service', () => ({
  notifierService: { notifyProfile: vi.fn(), notifyUser: vi.fn() },
}))

const mockTranslateText = vi.hoisted(() => vi.fn())

vi.mock('deepl-node', () => {
  return {
    DeepLClient: class {
      translateText = mockTranslateText
    },
  }
})

const mockMessageService = vi.hoisted(() => ({
  isConversationArchived: vi.fn().mockResolvedValue(false),
  resolveConversation: vi.fn(),
  acceptConversationOnReply: vi.fn(),
  promoteConversation: vi.fn(),
  sendMessage: vi.fn(),
}))

vi.mock('@/services/messaging.service', () => {
  const MessagingErrorCodes = {
    CONVERSATION_BLOCKED: 'CONVERSATION_BLOCKED',
    EMPTY_MESSAGE: 'EMPTY_MESSAGE',
  } as const
  type MessagingErrorCode = (typeof MessagingErrorCodes)[keyof typeof MessagingErrorCodes]
  class MessagingError extends Error {
    readonly code: MessagingErrorCode
    constructor(code: MessagingErrorCode, message: string) {
      super(message)
      this.name = 'MessagingError'
      this.code = code
    }
  }
  return {
    MessageService: {
      getInstance: () => mockMessageService,
    },
    MessagingError,
    MessagingErrorCodes,
  }
})

const mockComputeSendOutcome = vi.hoisted(() => vi.fn())

vi.mock('@/services/messaging.stateMachine', () => ({
  computeSendOutcome: mockComputeSendOutcome,
}))

const mockBroadcastToProfile = vi.hoisted(() => vi.fn())

const mockEvictAll = vi.hoisted(() => vi.fn())
vi.mock('@/services/cluster.service', () => ({
  ClusterService: { getInstance: () => ({ evictAll: mockEvictAll }) },
}))

const mockEnqueueSync = vi.hoisted(() => vi.fn())
vi.mock('@/queues/matchQueueQueue', () => ({ enqueueMatchQueueSync: mockEnqueueSync }))

const mockComputeHidden = vi.hoisted(() => vi.fn())
vi.mock('@/services/profileVisibility.service', () => ({
  computeHiddenFromResults: mockComputeHidden,
}))

vi.mock('@/utils/wsUtils', () => ({
  broadcastToProfile: mockBroadcastToProfile,
}))

const mockMapMessageToDTO = vi.hoisted(() => vi.fn((m: any) => ({ ...m, mapped: true })))

vi.mock('../../api/mappers/messaging.mappers', () => ({
  mapMessageToDTO: mockMapMessageToDTO,
}))

import adminRoutes from '../../api/routes/admin.route'
import adminContentRoutes from '../../api/routes/admin/content.route'
import { MockReply } from '../../test-utils/fastify'
import { ProfileTrustService } from '../../services/profileTrust.service'
import { Prisma } from '@prisma/client'
import { getLast7Days } from '../../api/adminHelpers'

class AdminMockFastify {
  public routes: Record<string, any> = {}
  public hooks: Record<string, any[]> = {}
  public log = { error: vi.fn(), warn: vi.fn(), info: vi.fn() }
  // Mirrors the WS plugin's profileId → Set<socket> map. Tests pre-populate
  // entries for recipients they want to receive a broadcast; absent entries
  // mean "offline" and exercise the pre-check path that skips broadcasting.
  public connections: Map<string, Set<unknown>> = new Map()
  public deleteUserSessions = vi.fn().mockResolvedValue(undefined)

  get(path: string, opts: any, handler?: any) {
    this.routes[`GET ${path}`] = typeof opts === 'function' ? opts : handler
  }
  post(path: string, opts: any, handler?: any) {
    this.routes[`POST ${path}`] = typeof opts === 'function' ? opts : handler
  }
  patch(path: string, opts: any, handler?: any) {
    this.routes[`PATCH ${path}`] = typeof opts === 'function' ? opts : handler
  }
  addHook(name: string, fn: any) {
    if (!this.hooks[name]) this.hooks[name] = []
    this.hooks[name].push(fn)
  }
  register() {}
}

let fastify: AdminMockFastify
let reply: MockReply

beforeEach(async () => {
  fastify = new AdminMockFastify()
  reply = new MockReply()
  await adminRoutes(fastify as any, {})
})

afterEach(() => {
  vi.clearAllMocks()
})

// Collects the `AND "<column>" <> ...` Prisma.Sql fragments interpolated into
// the raw stats queries, so tests can assert the ADMIN_PROFILE_ID exclusion
// is applied (and only applied) when the system sender is configured.
function adminExclusionFragments(column: string): any[] {
  return mockPrisma.$queryRaw.mock.calls
    .flat()
    .filter(
      (arg: any) =>
        arg && typeof arg === 'object' && typeof arg.sql === 'string' && arg.sql.includes(column)
    )
}

function adminSenderExclusionFragments(): any[] {
  return adminExclusionFragments('senderId')
}

function adminInitiatorExclusionFragments(): any[] {
  return adminExclusionFragments('initiatorProfileId')
}

describe('GET /stats', () => {
  it('returns dashboard stats', async () => {
    mockPrisma.user.count
      .mockResolvedValueOnce(5) // recentSignups
      .mockResolvedValueOnce(2) // blockedUsers
    mockPrisma.profile.count
      .mockResolvedValueOnce(80) // activeProfiles
      .mockResolvedValueOnce(3) // reportedProfiles
    mockPrisma.profileActivitySummary.groupBy.mockResolvedValueOnce([
      { segment: 'new', _count: { segment: 10 } },
      { segment: 'returning', _count: { segment: 30 } },
      { segment: 'frequent', _count: { segment: 20 } },
      { segment: 'dormant', _count: { segment: 40 } },
    ])

    const handler = fastify.routes['GET /stats']
    await handler({}, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.stats).toEqual({
      activeProfiles: 80,
      recentSignups: 5,
      blockedUsers: 2,
      reportedProfiles: 3,
      segmentCounts: [
        { segment: 'new', count: 10 },
        { segment: 'returning', count: 30 },
        { segment: 'frequent', count: 20 },
        { segment: 'dormant', count: 40 },
      ],
    })
  })

  it('handles errors gracefully', async () => {
    mockPrisma.user.count.mockRejectedValueOnce(new Error('DB error'))

    const handler = fastify.routes['GET /stats']
    await handler({}, reply)

    expect(reply.statusCode).toBe(500)
    expect(reply.payload.success).toBe(false)
  })
})

describe('GET /stats/daily', () => {
  it('returns daily series with zero-filled days', async () => {
    mockPrisma.$queryRaw
      .mockResolvedValueOnce([{ date: '2026-02-20', count: BigInt(3) }]) // signups
      .mockResolvedValueOnce([
        { date: '2026-02-19', count: BigInt(7) },
        { date: '2026-02-21', count: BigInt(2) },
      ]) // last seen
      .mockResolvedValueOnce([{ date: '2026-02-22', count: BigInt(1) }]) // blocked users
      .mockResolvedValueOnce([{ date: '2026-02-23', count: BigInt(2) }]) // reported profiles
      .mockResolvedValueOnce([{ date: '2026-03-29', count: BigInt(5) }]) // interactions
      .mockResolvedValueOnce([{ date: '2026-03-30', count: BigInt(2) }]) // matches
      .mockResolvedValueOnce([{ date: '2026-03-28', count: BigInt(10) }]) // messages

    const handler = fastify.routes['GET /stats/daily']
    await handler({}, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.dailySignups).toHaveLength(7)
    expect(reply.payload.dailyLastSeen).toHaveLength(7)
    expect(reply.payload.dailyBlockedUsers).toHaveLength(7)
    expect(reply.payload.dailyReportedProfiles).toHaveLength(7)
    expect(reply.payload.dailyInteractions).toHaveLength(7)
    expect(reply.payload.dailyMatches).toHaveLength(7)
    expect(reply.payload.dailyMessages).toHaveLength(7)

    // Verify zero-fill: each entry has date and count
    for (const entry of reply.payload.dailySignups) {
      expect(entry).toHaveProperty('date')
      expect(entry).toHaveProperty('count')
      expect(typeof entry.count).toBe('number')
    }
    for (const entry of reply.payload.dailyBlockedUsers) {
      expect(entry).toHaveProperty('date')
      expect(entry).toHaveProperty('count')
      expect(typeof entry.count).toBe('number')
    }
    for (const entry of reply.payload.dailyInteractions) {
      expect(entry).toHaveProperty('date')
      expect(entry).toHaveProperty('count')
      expect(typeof entry.count).toBe('number')
    }
  })

  it('returns all zeros when no data exists', async () => {
    mockPrisma.$queryRaw
      .mockResolvedValueOnce([]) // signups
      .mockResolvedValueOnce([]) // last seen
      .mockResolvedValueOnce([]) // blocked users
      .mockResolvedValueOnce([]) // reported profiles
      .mockResolvedValueOnce([]) // interactions
      .mockResolvedValueOnce([]) // matches
      .mockResolvedValueOnce([]) // messages

    const handler = fastify.routes['GET /stats/daily']
    await handler({}, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.dailySignups.every((d: any) => d.count === 0)).toBe(true)
    expect(reply.payload.dailyLastSeen.every((d: any) => d.count === 0)).toBe(true)
    expect(reply.payload.dailyBlockedUsers.every((d: any) => d.count === 0)).toBe(true)
    expect(reply.payload.dailyReportedProfiles.every((d: any) => d.count === 0)).toBe(true)
    expect(reply.payload.dailyInteractions.every((d: any) => d.count === 0)).toBe(true)
    expect(reply.payload.dailyMatches.every((d: any) => d.count === 0)).toBe(true)
    expect(reply.payload.dailyMessages.every((d: any) => d.count === 0)).toBe(true)
  })

  it('counts daily active as distinct profiles with a session that day', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([])

    const handler = fastify.routes['GET /stats/daily']
    await handler({}, reply)

    // Second query = dailyLastSeen. Counting rows by ProfileActivitySummary.lastSeenAt
    // would put each profile only on its most recent day.
    const sql = mockPrisma.$queryRaw.mock.calls[1][0].join('')
    expect(sql).toContain('COUNT(DISTINCT "profileId")')
    expect(sql).toContain('FROM "ProfileSessionLog"')
    expect(sql).not.toContain('ProfileActivitySummary')
  })

  it('excludes ADMIN_PROFILE_ID messages when a system sender is configured', async () => {
    mockAppConfig.ADMIN_PROFILE_ID = 'sys-sender'
    mockPrisma.$queryRaw.mockResolvedValue([])

    const handler = fastify.routes['GET /stats/daily']
    await handler({}, reply)

    const fragments = adminSenderExclusionFragments()
    expect(fragments).toHaveLength(1)
    expect(fragments[0].values).toContain('sys-sender')
  })

  it('does not filter messages when ADMIN_PROFILE_ID is not configured', async () => {
    mockAppConfig.ADMIN_PROFILE_ID = undefined as any
    mockPrisma.$queryRaw.mockResolvedValue([])

    const handler = fastify.routes['GET /stats/daily']
    await handler({}, reply)

    expect(adminSenderExclusionFragments()).toHaveLength(0)
    mockAppConfig.ADMIN_PROFILE_ID = 'sys-sender'
  })

  it('handles errors gracefully', async () => {
    mockPrisma.$queryRaw.mockRejectedValueOnce(new Error('DB error'))

    const handler = fastify.routes['GET /stats/daily']
    await handler({}, reply)

    expect(reply.statusCode).toBe(500)
    expect(reply.payload.success).toBe(false)
  })
})

describe('GET /stats/breakdown', () => {
  it('returns three zero-filled hourly series for interactions over 72h by default', async () => {
    mockPrisma.$queryRaw
      .mockResolvedValueOnce([]) // likes
      .mockResolvedValueOnce([]) // anonymous
      .mockResolvedValueOnce([]) // matches

    const handler = fastify.routes['GET /stats/breakdown']
    await handler({ query: {} }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.metric).toBe('interactions')
    expect(reply.payload.range).toBe('72h')
    expect(reply.payload.unit).toBe('hour')
    expect(reply.payload.buckets).toHaveLength(72)
    expect(reply.payload.series).toHaveLength(3)
    expect(reply.payload.series.map((s: any) => s.key)).toEqual(['likes', 'anonymous', 'matches'])
    for (const s of reply.payload.series) {
      expect(s.data).toHaveLength(72)
      expect(s.data.every((d: any) => d.count === 0)).toBe(true)
    }
  })

  it('returns 24 hourly buckets when range=24h', async () => {
    mockPrisma.$queryRaw
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])

    const handler = fastify.routes['GET /stats/breakdown']
    await handler({ query: { range: '24h' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.unit).toBe('hour')
    expect(reply.payload.buckets).toHaveLength(24)
    for (const s of reply.payload.series) {
      expect(s.data).toHaveLength(24)
    }
  })

  it('returns 7 daily buckets when range=7d', async () => {
    mockPrisma.$queryRaw
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])

    const handler = fastify.routes['GET /stats/breakdown']
    await handler({ query: { range: '7d' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.unit).toBe('day')
    expect(reply.payload.buckets).toHaveLength(7)
    for (const s of reply.payload.series) {
      expect(s.data).toHaveLength(7)
    }
  })

  it('returns messages and conversations series when metric=messages', async () => {
    mockPrisma.$queryRaw
      .mockResolvedValueOnce([]) // messages
      .mockResolvedValueOnce([]) // conversations

    const handler = fastify.routes['GET /stats/breakdown']
    await handler({ query: { metric: 'messages', range: '24h' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.metric).toBe('messages')
    expect(reply.payload.series).toHaveLength(2)
    expect(reply.payload.series.map((s: any) => s.key)).toEqual(['messages', 'conversations'])
    for (const s of reply.payload.series) {
      expect(s.data).toHaveLength(24)
    }
  })

  it('returns a signups series counted from User.createdAt when metric=signups', async () => {
    mockPrisma.$queryRaw.mockResolvedValueOnce([])

    const handler = fastify.routes['GET /stats/breakdown']
    await handler({ query: { metric: 'signups', range: '7d' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.metric).toBe('signups')
    expect(reply.payload.series.map((s: any) => s.key)).toEqual(['signups'])
    expect(reply.payload.series[0].data).toHaveLength(7)
    expect(mockPrisma.$queryRaw).toHaveBeenCalledTimes(1)
    expect(mockPrisma.$queryRaw.mock.calls[0][0].join('')).toContain('FROM "User"')
  })

  it('returns distinct active profiles from the session log when metric=active', async () => {
    mockPrisma.$queryRaw.mockResolvedValueOnce([])

    const handler = fastify.routes['GET /stats/breakdown']
    await handler({ query: { metric: 'active', range: '24h' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.metric).toBe('active')
    expect(reply.payload.series.map((s: any) => s.key)).toEqual(['active'])
    expect(reply.payload.series[0].data).toHaveLength(24)
    const sql = mockPrisma.$queryRaw.mock.calls[0][0].join('')
    expect(sql).toContain('COUNT(DISTINCT "profileId")')
    expect(sql).toContain('FROM "ProfileSessionLog"')
  })

  it('falls back to interactions for an unknown metric', async () => {
    mockPrisma.$queryRaw
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([])

    const handler = fastify.routes['GET /stats/breakdown']
    await handler({ query: { metric: 'bogus' } }, reply)

    expect(reply.payload.metric).toBe('interactions')
  })

  it('excludes ADMIN_PROFILE_ID from the messages series when configured', async () => {
    mockAppConfig.ADMIN_PROFILE_ID = 'sys-sender'
    mockPrisma.$queryRaw
      .mockResolvedValueOnce([]) // messages
      .mockResolvedValueOnce([]) // conversations

    const handler = fastify.routes['GET /stats/breakdown']
    await handler({ query: { metric: 'messages', range: '24h' } }, reply)

    const fragments = adminSenderExclusionFragments()
    expect(fragments).toHaveLength(1)
    expect(fragments[0].values).toContain('sys-sender')
  })

  it('excludes ADMIN_PROFILE_ID-initiated conversations when configured', async () => {
    mockAppConfig.ADMIN_PROFILE_ID = 'sys-sender'
    mockPrisma.$queryRaw
      .mockResolvedValueOnce([]) // messages
      .mockResolvedValueOnce([]) // conversations

    const handler = fastify.routes['GET /stats/breakdown']
    await handler({ query: { metric: 'messages', range: '24h' } }, reply)

    const fragments = adminInitiatorExclusionFragments()
    expect(fragments).toHaveLength(1)
    expect(fragments[0].values).toContain('sys-sender')
  })

  it('does not filter the messages series when ADMIN_PROFILE_ID is not configured', async () => {
    mockAppConfig.ADMIN_PROFILE_ID = undefined as any
    mockPrisma.$queryRaw
      .mockResolvedValueOnce([]) // messages
      .mockResolvedValueOnce([]) // conversations

    const handler = fastify.routes['GET /stats/breakdown']
    await handler({ query: { metric: 'messages', range: '24h' } }, reply)

    expect(adminSenderExclusionFragments()).toHaveLength(0)
    expect(adminInitiatorExclusionFragments()).toHaveLength(0)
    mockAppConfig.ADMIN_PROFILE_ID = 'sys-sender'
  })

  it('zero-fills missing buckets and preserves matched bucket counts', async () => {
    // Pick the most-recent hour bucket so we know the bucket key matches.
    const now = new Date()
    const hour = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), now.getUTCHours())
    )
    const key = hour.toISOString().slice(0, 13)

    mockPrisma.$queryRaw
      .mockResolvedValueOnce([{ bucket: key, count: BigInt(4) }])
      .mockResolvedValueOnce([{ bucket: key, count: BigInt(1) }])
      .mockResolvedValueOnce([{ bucket: key, count: BigInt(2) }])

    const handler = fastify.routes['GET /stats/breakdown']
    await handler({ query: { range: '24h' } }, reply)

    const likes = reply.payload.series.find((s: any) => s.key === 'likes')
    const last = likes.data[likes.data.length - 1]
    expect(last.count).toBe(4)
    expect(likes.data.slice(0, -1).every((d: any) => d.count === 0)).toBe(true)
  })

  it('handles errors gracefully', async () => {
    mockPrisma.$queryRaw.mockRejectedValueOnce(new Error('DB error'))

    const handler = fastify.routes['GET /stats/breakdown']
    await handler({ query: {} }, reply)

    expect(reply.statusCode).toBe(500)
    expect(reply.payload.success).toBe(false)
  })
})

describe('GET /users', () => {
  it('returns paginated user list', async () => {
    mockPrisma.user.findMany.mockResolvedValue([
      {
        id: 'user1',
        email: 'test@test.com',
        phonenumber: null,
        isActive: true,
        isBlocked: false,
        isRegistrationConfirmed: true,
        emailPreferences: [{ scope: 'notifications', granted: true }],
        roles: ['user'],
        createdAt: new Date(),
        language: 'en',
        originDomain: 'example.org',
      },
    ])
    mockPrisma.user.count.mockResolvedValue(1)

    const handler = fastify.routes['GET /users']
    await handler({ query: { page: '1', pageSize: '25' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.total).toBe(1)
    expect(reply.payload.users).toHaveLength(1)
    expect(reply.payload.users[0]).toMatchObject({
      id: 'user1',
      email: 'test@test.com',
      emailPreferences: { notifications: true, reminders: false, newsletter: false },
    })
  })

  it('filters to users without a profile when hasProfile=false', async () => {
    mockPrisma.user.findMany.mockResolvedValue([])
    mockPrisma.user.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /users']
    await handler({ query: { page: '1', pageSize: '25', hasProfile: 'false' } }, reply)

    expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { AND: [{ profile: null }] } })
    )
  })

  it('filters to users with a profile when hasProfile=true', async () => {
    mockPrisma.user.findMany.mockResolvedValue([])
    mockPrisma.user.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /users']
    await handler({ query: { page: '1', pageSize: '25', hasProfile: 'true' } }, reply)

    expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { AND: [{ profile: { isNot: null } }] } })
    )
  })

  it('applies search filter alongside hasProfile', async () => {
    mockPrisma.user.findMany.mockResolvedValue([])
    mockPrisma.user.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /users']
    await handler(
      { query: { page: '1', pageSize: '25', search: 'test@', hasProfile: 'false' } },
      reply
    )

    expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            {
              OR: [
                { id: { contains: 'test@', mode: 'insensitive' } },
                { email: { contains: 'test@', mode: 'insensitive' } },
                { phonenumber: { contains: 'test@' } },
              ],
            },
            { profile: null },
          ],
        },
      })
    )
  })
})

describe('GET /users/:id', () => {
  it('returns user detail with lastSeenAt flattened from activitySummary', async () => {
    const seen = new Date('2026-04-22T09:00:00Z')
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'user1',
      email: 'test@test.com',
      isActive: true,
      emailPreferences: [
        { scope: 'notifications', granted: false },
        { scope: 'reminders', granted: true },
        { scope: 'newsletter', granted: true },
      ],
      isPushNotificationEnabled: true,
      _count: { pushSubscription: 2 },
      profile: {
        id: 'prof1',
        publicName: 'Test',
        isActive: true,
        isSocialActive: true,
        isDatingActive: false,
        activitySummary: { lastSeenAt: seen },
      },
    })

    const handler = fastify.routes['GET /users/:id']
    await handler({ params: { id: 'user1' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.user).toMatchObject({
      id: 'user1',
      emailPreferences: { notifications: false, reminders: true, newsletter: true },
      isPushNotificationEnabled: true,
      pushSubscriptionCount: 2,
      lastSeenAt: seen,
      profile: {
        id: 'prof1',
        publicName: 'Test',
        isActive: true,
        isSocialActive: true,
        isDatingActive: false,
      },
    })
    expect(reply.payload.user.profile).not.toHaveProperty('activitySummary')
    expect(reply.payload.user).not.toHaveProperty('_count')
  })

  it('returns lastSeenAt: null when the user has no profile', async () => {
    mockPrisma.user.findUnique.mockResolvedValue({
      id: 'user2',
      email: 'x@y.z',
      isActive: false,
      emailPreferences: [],
      _count: { pushSubscription: 0 },
      profile: null,
    })

    const handler = fastify.routes['GET /users/:id']
    await handler({ params: { id: 'user2' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.user).toMatchObject({
      id: 'user2',
      lastSeenAt: null,
      emailPreferences: { notifications: false, reminders: false, newsletter: false },
      profile: null,
    })
  })

  it('returns 404 for missing user', async () => {
    mockPrisma.user.findUnique.mockResolvedValue(null)

    const handler = fastify.routes['GET /users/:id']
    await handler({ params: { id: 'nonexistent' } }, reply)

    expect(reply.statusCode).toBe(404)
  })
})

describe('PATCH /users/:id', () => {
  it("blocking bumps tokenVersion and deletes all of the user's sessions", async () => {
    const updatedUser = { id: 'user1', isActive: false, isBlocked: true }
    mockPrisma.user.update.mockResolvedValue({ ...updatedUser, profile: { id: 'prof1' } })

    const handler = fastify.routes['PATCH /users/:id']
    await handler({ params: { id: 'user1' }, body: { isActive: false, isBlocked: true } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toEqual({ success: true, user: updatedUser })
    expect(fastify.deleteUserSessions).toHaveBeenCalledWith('user1')
    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user1' },
      data: {
        isActive: false,
        isBlocked: true,
        tokenVersion: { increment: 1 },
        loginToken: null,
        loginTokenExp: null,
      },
      omit: {
        tokenVersion: true,
        loginToken: true,
        loginTokenExp: true,
      },
      include: { profile: { select: { id: true } } },
    })
  })

  it("blocking closes the user's live sockets and evicts cached map indexes", async () => {
    mockPrisma.user.update.mockResolvedValue({
      id: 'user1',
      isBlocked: true,
      profile: { id: 'prof1' },
    })
    const socket = { close: vi.fn() }
    fastify.connections.set('prof1', new Set([socket]))
    mockEvictAll.mockClear()

    const handler = fastify.routes['PATCH /users/:id']
    await handler({ params: { id: 'user1' }, body: { isBlocked: true } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(socket.close).toHaveBeenCalled()
    expect(mockEvictAll).toHaveBeenCalled()
  })

  it('unblocking does not bump tokenVersion or delete sessions', async () => {
    mockEvictAll.mockClear()
    mockPrisma.user.update.mockResolvedValue({ id: 'user1', isBlocked: false })

    const handler = fastify.routes['PATCH /users/:id']
    await handler({ params: { id: 'user1' }, body: { isBlocked: false } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(fastify.deleteUserSessions).not.toHaveBeenCalled()
    expect(mockPrisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { isBlocked: false } })
    )
    // Unblocking must also rebuild indexes that were built while blocked
    expect(mockEvictAll).toHaveBeenCalled()
  })

  it('returns 400 when no valid fields provided', async () => {
    const handler = fastify.routes['PATCH /users/:id']
    await handler({ params: { id: 'user1' }, body: {} }, reply)

    expect(reply.statusCode).toBe(400)
  })

  it('updates language and originDomain', async () => {
    const updatedUser = { id: 'user1', language: 'hu', originDomain: 'newbrand.example' }
    mockPrisma.user.update.mockResolvedValue({ ...updatedUser, profile: { id: 'prof1' } })

    const handler = fastify.routes['PATCH /users/:id']
    await handler(
      { params: { id: 'user1' }, body: { language: 'hu', originDomain: 'newbrand.example' } },
      reply
    )

    expect(reply.statusCode).toBe(200)
    expect(mockPrisma.user.update).toHaveBeenCalledWith({
      where: { id: 'user1' },
      data: { language: 'hu', originDomain: 'newbrand.example' },
      omit: {
        tokenVersion: true,
        loginToken: true,
        loginTokenExp: true,
      },
      include: { profile: { select: { id: true } } },
    })
  })

  it('trims originDomain before saving', async () => {
    mockPrisma.user.update.mockResolvedValue({ id: 'user1', originDomain: 'example.org' })

    const handler = fastify.routes['PATCH /users/:id']
    await handler({ params: { id: 'user1' }, body: { originDomain: '  example.org  ' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(mockPrisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { originDomain: 'example.org' } })
    )
  })

  it('returns 400 for an unsupported language', async () => {
    const handler = fastify.routes['PATCH /users/:id']
    await handler({ params: { id: 'user1' }, body: { language: 'xx' } }, reply)

    expect(reply.statusCode).toBe(400)
    expect(mockPrisma.user.update).not.toHaveBeenCalled()
  })

  // Object prototype members must not be accepted as locales: appLocales is a
  // plain object, so `'constructor' in appLocales` was true.
  it('returns 400 for an Object prototype member as language', async () => {
    const handler = fastify.routes['PATCH /users/:id']
    await handler({ params: { id: 'user1' }, body: { language: 'constructor' } }, reply)

    expect(reply.statusCode).toBe(400)
    expect(mockPrisma.user.update).not.toHaveBeenCalled()
  })

  it('returns 400 for a blank originDomain', async () => {
    const handler = fastify.routes['PATCH /users/:id']
    await handler({ params: { id: 'user1' }, body: { originDomain: '   ' } }, reply)

    expect(reply.statusCode).toBe(400)
    expect(mockPrisma.user.update).not.toHaveBeenCalled()
  })

  it('handles errors gracefully', async () => {
    mockPrisma.user.update.mockRejectedValueOnce(new Error('DB error'))

    const handler = fastify.routes['PATCH /users/:id']
    await handler({ params: { id: 'user1' }, body: { isActive: true } }, reply)

    expect(reply.statusCode).toBe(500)
  })

  describe('match queue sync', () => {
    const patchUser = (body: object) =>
      fastify.routes['PATCH /users/:id']({ params: { id: 'user1' }, body }, reply)

    beforeEach(() => {
      mockEnqueueSync.mockReset()
      mockPrisma.user.update.mockResolvedValue({ id: 'user1', profile: { id: 'prof1' } })
    })

    it.each([true, false])(
      "enqueues the user's profile when isBlocked is %s",
      async (isBlocked) => {
        await patchUser({ isBlocked })
        expect(reply.statusCode).toBe(200)
        expect(mockEnqueueSync).toHaveBeenCalledExactlyOnceWith('prof1')
      }
    )

    it('enqueues nothing for other fields, a user without a profile, or a failed update', async () => {
      await patchUser({ language: 'hu', isActive: false })
      mockPrisma.user.update.mockResolvedValue({ id: 'user1', profile: null })
      await patchUser({ isBlocked: true })
      expect(reply.statusCode).toBe(200)
      mockPrisma.user.update.mockRejectedValue(new Error('db down'))
      await patchUser({ isBlocked: true })
      expect(reply.statusCode).toBe(500)

      expect(mockEnqueueSync).not.toHaveBeenCalled()
    })

    it('enqueues even if ending the sessions of a blocked user fails', async () => {
      fastify.deleteUserSessions.mockRejectedValueOnce(new Error('redis down'))
      await patchUser({ isBlocked: true })
      expect(mockEnqueueSync).toHaveBeenCalledExactlyOnceWith('prof1')
    })
  })
})

describe('GET /users/origins', () => {
  it('returns distinct origin domain list', async () => {
    mockPrisma.user.groupBy.mockResolvedValue([
      { originDomain: 'example.org' },
      { originDomain: 'other.example' },
    ])

    const handler = fastify.routes['GET /users/origins']
    await handler({}, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.origins).toEqual(['example.org', 'other.example'])
    expect(mockPrisma.user.groupBy).toHaveBeenCalledWith({
      by: ['originDomain'],
      where: { originDomain: { not: '' } },
      orderBy: { originDomain: 'asc' },
    })
  })

  it('handles errors gracefully', async () => {
    mockPrisma.user.groupBy.mockRejectedValueOnce(new Error('DB error'))

    const handler = fastify.routes['GET /users/origins']
    await handler({}, reply)

    expect(reply.statusCode).toBe(500)
  })
})

describe('GET /profiles/countries', () => {
  it('returns distinct country list', async () => {
    mockPrisma.profile.groupBy.mockResolvedValue([
      { country: 'DE' },
      { country: 'FR' },
      { country: 'GB' },
    ])

    const handler = fastify.routes['GET /profiles/countries']
    await handler({}, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.countries).toEqual(['DE', 'FR', 'GB'])
  })
})

describe('GET /profiles', () => {
  it('returns paginated profile list', async () => {
    const mockProfiles = [
      {
        id: 'prof1',
        publicName: 'Test User',
        country: 'DE',
        cityName: 'Berlin',
        isActive: true,
        _count: { trustFlags: 0 },
      },
    ]
    mockPrisma.profile.findMany.mockResolvedValue(mockProfiles)
    mockPrisma.profile.count.mockResolvedValue(1)

    const handler = fastify.routes['GET /profiles']
    await handler({ query: { page: '1', pageSize: '25', search: '' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.profiles).toHaveLength(1)
    expect(reply.payload.profiles[0].id).toBe('prof1')
    expect(reply.payload.profiles[0].hasActiveTrustFlag).toBe(false)
    expect(reply.payload.total).toBe(1)
  })

  it('exposes hasActiveTrustFlag derived from _count.trustFlags', async () => {
    mockPrisma.profile.findMany.mockResolvedValue([
      { id: 'p1', _count: { trustFlags: 1 } },
      { id: 'p2', _count: { trustFlags: 0 } },
    ])
    mockPrisma.profile.count.mockResolvedValue(2)

    const handler = fastify.routes['GET /profiles']
    await handler({ query: {} }, reply)

    const profiles = reply.payload.profiles as Array<{ id: string; hasActiveTrustFlag: boolean }>
    expect(profiles.find((p) => p.id === 'p1')?.hasActiveTrustFlag).toBe(true)
    expect(profiles.find((p) => p.id === 'p2')?.hasActiveTrustFlag).toBe(false)
  })

  it('filters by country when provided', async () => {
    mockPrisma.profile.findMany.mockResolvedValue([])
    mockPrisma.profile.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /profiles']
    await handler({ query: { page: '1', pageSize: '25', search: '', country: 'DE' } }, reply)

    expect(mockPrisma.profile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ country: 'DE' }] },
      })
    )
  })

  it('filters by segments when provided', async () => {
    mockPrisma.profile.findMany.mockResolvedValue([])
    mockPrisma.profile.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /profiles']
    await handler(
      { query: { page: '1', pageSize: '25', search: '', segments: 'new,frequent' } },
      reply
    )

    expect(mockPrisma.profile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { AND: [{ activitySummary: { segment: { in: ['new', 'frequent'] } } }] },
      })
    )
  })

  it('combines country and segments filters', async () => {
    mockPrisma.profile.findMany.mockResolvedValue([])
    mockPrisma.profile.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /profiles']
    await handler(
      { query: { page: '1', pageSize: '25', search: '', country: 'AT', segments: 'dormant' } },
      reply
    )

    expect(mockPrisma.profile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [{ country: 'AT' }, { activitySummary: { segment: { in: ['dormant'] } } }],
        },
      })
    )
  })

  it('orders by creation date by default', async () => {
    mockPrisma.profile.findMany.mockResolvedValue([])
    mockPrisma.profile.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /profiles']
    await handler({ query: {} }, reply)

    expect(mockPrisma.profile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: {}, orderBy: [{ createdAt: 'desc' }] })
    )
  })

  it('sort=lastActive orders by last seen and lists only seen profiles', async () => {
    mockPrisma.profile.findMany.mockResolvedValue([])
    mockPrisma.profile.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /profiles']
    await handler({ query: { sort: 'lastActive', country: 'DE' } }, reply)

    const where = { AND: [{ country: 'DE' }, { activitySummary: { isNot: null } }] }
    expect(mockPrisma.profile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where,
        orderBy: [{ activitySummary: { lastSeenAt: 'desc' } }],
      })
    )
    expect(mockPrisma.profile.count).toHaveBeenCalledWith({ where })
  })

  it('selects the activity summary segment and last seen time', async () => {
    mockPrisma.profile.findMany.mockResolvedValue([])
    mockPrisma.profile.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /profiles']
    await handler({ query: {} }, reply)

    const args = mockPrisma.profile.findMany.mock.calls[0][0]
    expect(args.select.activitySummary).toEqual({ select: { segment: true, lastSeenAt: true } })
    expect(args.select.hasFace).toBe(true)
  })

  it('search OR clause includes id, publicName, cityName, country, userId, user email and phone', async () => {
    mockPrisma.profile.findMany.mockResolvedValue([])
    mockPrisma.profile.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /profiles']
    await handler({ query: { page: '1', pageSize: '25', search: 'cmod8' } }, reply)

    expect(mockPrisma.profile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          AND: [
            {
              OR: [
                { id: { contains: 'cmod8', mode: 'insensitive' } },
                { publicName: { contains: 'cmod8', mode: 'insensitive' } },
                { cityName: { contains: 'cmod8', mode: 'insensitive' } },
                { country: { contains: 'cmod8', mode: 'insensitive' } },
                { userId: { contains: 'cmod8', mode: 'insensitive' } },
                { user: { email: { contains: 'cmod8', mode: 'insensitive' } } },
                { user: { phonenumber: { contains: 'cmod8' } } },
              ],
            },
          ],
        },
      })
    )
  })
})

describe('GET /profiles/:id/activity', () => {
  beforeEach(() => {
    mockPrisma.conversationParticipant.count.mockResolvedValue(5)
    mockPrisma.conversation.count.mockResolvedValue(2)
    mockPrisma.message.count.mockResolvedValueOnce(40).mockResolvedValueOnce(31)
    mockPrisma.likedProfile.count
      .mockResolvedValueOnce(12)
      .mockResolvedValueOnce(9)
      .mockResolvedValueOnce(3)
    mockPrisma.$queryRaw.mockResolvedValue([])
  })

  it('returns conversation, message, like and match counts', async () => {
    const handler = fastify.routes['GET /profiles/:id/activity']
    await handler({ params: { id: 'p1' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toMatchObject({
      success: true,
      activity: {
        conversations: { participating: 5, initiated: 2 },
        messages: { sent: 40, received: 31 },
        likes: { sent: 12, received: 9 },
        matches: 3,
      },
    })
  })

  it('returns a zero-filled 7-day series for each figure, split like the totals', async () => {
    const days = getLast7Days()
    mockPrisma.$queryRaw
      .mockResolvedValueOnce([{ date: days[6], initiated: BigInt(1), joined: BigInt(2) }])
      .mockResolvedValueOnce([
        { date: days[0], sent: BigInt(4), received: BigInt(1) },
        { date: days[6], sent: BigInt(0), received: BigInt(2) },
      ])
      .mockResolvedValueOnce([{ date: days[3], sent: BigInt(3), received: BigInt(0) }])
      .mockResolvedValueOnce([]) // matches

    const handler = fastify.routes['GET /profiles/:id/activity']
    await handler({ params: { id: 'p1' } }, reply)

    const { daily } = reply.payload.activity
    const pick = (series: Record<string, unknown>[], key: string) => series.map((d) => d[key])
    expect(pick(daily.conversations, 'date')).toEqual(days)
    expect(pick(daily.conversations, 'initiated')).toEqual([0, 0, 0, 0, 0, 0, 1])
    expect(pick(daily.conversations, 'joined')).toEqual([0, 0, 0, 0, 0, 0, 2])
    expect(pick(daily.messages, 'sent')).toEqual([4, 0, 0, 0, 0, 0, 0])
    expect(pick(daily.messages, 'received')).toEqual([1, 0, 0, 0, 0, 0, 2])
    expect(pick(daily.likes, 'sent')).toEqual([0, 0, 0, 3, 0, 0, 0])
    expect(pick(daily.likes, 'received')).toEqual([0, 0, 0, 0, 0, 0, 0])
    expect(pick(daily.matches, 'count')).toEqual([0, 0, 0, 0, 0, 0, 0])
  })

  it('excludes the system sender from the daily message series only when configured', async () => {
    const handler = fastify.routes['GET /profiles/:id/activity']
    await handler({ params: { id: 'p1' } }, reply)
    expect(adminSenderExclusionFragments()).toHaveLength(1)

    mockPrisma.$queryRaw.mockClear()
    mockAppConfig.ADMIN_PROFILE_ID = undefined as any
    await handler({ params: { id: 'p1' } }, reply)
    mockAppConfig.ADMIN_PROFILE_ID = 'sys-sender'
    expect(adminSenderExclusionFragments()).toHaveLength(0)
  })

  it('counts each figure with the expected filter', async () => {
    const handler = fastify.routes['GET /profiles/:id/activity']
    await handler({ params: { id: 'p1' } }, reply)

    expect(mockPrisma.conversationParticipant.count).toHaveBeenCalledWith({
      where: { profileId: 'p1' },
    })
    expect(mockPrisma.conversation.count).toHaveBeenCalledWith({
      where: { initiatorProfileId: 'p1' },
    })
    expect(mockPrisma.message.count.mock.calls).toEqual([
      [{ where: { senderId: 'p1' } }],
      [
        {
          where: {
            senderId: { notIn: ['p1', 'sys-sender'] },
            conversation: { participants: { some: { profileId: 'p1' } } },
          },
        },
      ],
    ])
    expect(mockPrisma.likedProfile.count.mock.calls).toEqual([
      [{ where: { fromId: 'p1' } }],
      [{ where: { toId: 'p1' } }],
      [{ where: { fromId: 'p1', to: { likesSent: { some: { toId: 'p1' } } } } }],
    ])
  })

  it('does not exclude a system sender when ADMIN_PROFILE_ID is not configured', async () => {
    mockAppConfig.ADMIN_PROFILE_ID = undefined as any
    const handler = fastify.routes['GET /profiles/:id/activity']
    await handler({ params: { id: 'p1' } }, reply)
    mockAppConfig.ADMIN_PROFILE_ID = 'sys-sender'

    expect(mockPrisma.message.count.mock.calls[1][0].where.senderId).toEqual({ notIn: ['p1'] })
  })

  it('returns 500 when a count fails', async () => {
    mockPrisma.likedProfile.count.mockReset().mockRejectedValue(new Error('DB error'))
    const handler = fastify.routes['GET /profiles/:id/activity']
    await handler({ params: { id: 'p1' } }, reply)

    expect(reply.statusCode).toBe(500)
  })
})

describe('GET /profiles/:id', () => {
  it('returns profile detail with trustFlags and hasActiveTrustFlag derived', async () => {
    const mockProfile = {
      id: 'prof1',
      publicName: 'Test',
      user: { id: 'user1' },
      profileImages: [],
      trustFlags: [
        {
          id: 'f1',
          reason: 'PROFILE_UNVETTED',
          flaggedBy: 'admin:manual',
          evidence: 'hold',
        },
      ],
    }
    mockPrisma.profile.findUnique.mockResolvedValue(mockProfile)

    const handler = fastify.routes['GET /profiles/:id']
    await handler({ params: { id: 'prof1' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.profile.id).toBe('prof1')
    expect(reply.payload.profile.trustFlags).toHaveLength(1)
    expect(reply.payload.profile.hasActiveTrustFlag).toBe(true)
  })

  it('maps gallery images to id, hasFace, sorted position and variant URLs', async () => {
    mockPrisma.profile.findUnique.mockResolvedValue({
      id: 'p3',
      trustFlags: [],
      profileImages: [
        { image: { id: 'img1', storagePath: 'ab/p3/img1', hasFace: true } },
        { image: { id: 'img2', storagePath: 'ab/p3/img2', hasFace: false } },
      ],
    })
    const handler = fastify.routes['GET /profiles/:id']
    await handler({ params: { id: 'p3' } }, reply)

    const images = reply.payload.profile.profileImages
    expect(images.map((i: any) => [i.id, i.hasFace, i.position])).toEqual([
      ['img1', true, 0],
      ['img2', false, 1],
    ])
    expect(images[0]).not.toHaveProperty('storagePath')
    expect(images[0].variants).toContainEqual({
      size: 'thumb',
      url: 'https://media.example.org/images/ab/p3/img1-thumb.webp',
    })
  })

  it('reports hasActiveTrustFlag=false when no flags', async () => {
    mockPrisma.profile.findUnique.mockResolvedValue({ id: 'p2', profileImages: [], trustFlags: [] })
    const handler = fastify.routes['GET /profiles/:id']
    await handler({ params: { id: 'p2' } }, reply)
    expect(reply.payload.profile.hasActiveTrustFlag).toBe(false)
  })

  it('returns 404 for missing profile', async () => {
    mockPrisma.profile.findUnique.mockResolvedValue(null)

    const handler = fastify.routes['GET /profiles/:id']
    await handler({ params: { id: 'nonexistent' } }, reply)

    expect(reply.statusCode).toBe(404)
  })
})

describe('PATCH /profiles/:id', () => {
  it('overrides hasFace and re-derives isHiddenFromResults', async () => {
    mockEnqueueSync.mockReset()
    mockComputeHidden.mockResolvedValue(false)
    mockPrisma.profile.update.mockResolvedValue({ id: 'p1', hasFace: true })
    const handler = fastify.routes['PATCH /profiles/:id']
    await handler({ params: { id: 'p1' }, body: { hasFace: true } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.profile).toEqual({ id: 'p1', hasFace: true })
    expect(mockPrisma.profile.update).toHaveBeenCalledWith({
      where: { id: 'p1' },
      data: { hasFace: true, isHiddenFromResults: false },
      select: { id: true, hasFace: true },
    })
    expect(mockComputeHidden).toHaveBeenCalledWith(mockPrisma, 'p1', true)
    expect(mockEnqueueSync).toHaveBeenCalledExactlyOnceWith('p1')
  })

  it('rejects a non-boolean hasFace', async () => {
    mockPrisma.profile.update.mockClear()
    const handler = fastify.routes['PATCH /profiles/:id']
    await handler({ params: { id: 'p1' }, body: { hasFace: 'yes' } }, reply)

    expect(reply.statusCode).toBe(400)
    expect(mockPrisma.profile.update).not.toHaveBeenCalled()
  })

  it('returns 404 for a missing profile and enqueues no match queue sync', async () => {
    mockEnqueueSync.mockReset()
    mockPrisma.profile.update.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('not found', {
        code: 'P2025',
        clientVersion: 'test',
      })
    )
    const handler = fastify.routes['PATCH /profiles/:id']
    await handler({ params: { id: 'missing' }, body: { hasFace: false } }, reply)

    expect(reply.statusCode).toBe(404)
    expect(mockEnqueueSync).not.toHaveBeenCalled()
  })
})

describe('POST /tags', () => {
  it('creates a new tag', async () => {
    const mockTag = {
      id: 'tag-new',
      slug: 'hiking',
      name: 'Hiking',
      translations: [{ locale: 'en', name: 'Hiking' }],
      _count: { profiles: 0 },
    }
    mockPrisma.tag.create.mockResolvedValue(mockTag)

    const handler = fastify.routes['POST /tags']
    await handler({ body: { name: 'Hiking' } }, reply)

    expect(reply.statusCode).toBe(201)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.tag).toEqual(mockTag)
  })

  it('uses provided slug if given', async () => {
    mockPrisma.tag.create.mockResolvedValue({ id: 'tag-new' })

    const handler = fastify.routes['POST /tags']
    await handler({ body: { name: 'Hiking', slug: 'custom-slug' } }, reply)

    expect(mockPrisma.tag.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ slug: 'custom-slug' }),
      })
    )
  })

  it('returns 400 when name is missing', async () => {
    const handler = fastify.routes['POST /tags']
    await handler({ body: {} }, reply)

    expect(reply.statusCode).toBe(400)
  })

  it('handles errors gracefully', async () => {
    mockPrisma.tag.create.mockRejectedValueOnce(new Error('Unique constraint'))

    const handler = fastify.routes['POST /tags']
    await handler({ body: { name: 'Duplicate' } }, reply)

    expect(reply.statusCode).toBe(500)
  })
})

describe('GET /tags', () => {
  it('returns paginated tag list', async () => {
    const mockTags = [
      {
        id: 'tag1',
        slug: 'hiking',
        name: 'Hiking',
        isUserCreated: false,
        isApproved: true,
        createdAt: new Date(),
        translations: [{ locale: 'en', name: 'Hiking' }],
        _count: { profiles: 5 },
      },
    ]
    mockPrisma.tag.findMany.mockResolvedValue(mockTags)
    mockPrisma.tag.count.mockResolvedValue(1)

    const handler = fastify.routes['GET /tags']
    await handler({ query: { page: '1', pageSize: '25', search: '' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.tags).toEqual(mockTags)
    expect(reply.payload.total).toBe(1)
  })

  it("includes profile count and the submitting user's profile", async () => {
    mockPrisma.tag.findMany.mockResolvedValue([])
    mockPrisma.tag.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /tags']
    await handler({ query: {} }, reply)

    expect(mockPrisma.tag.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          _count: { select: { profiles: true } },
          creator: { select: { profile: { select: { id: true, publicName: true } } } },
        }),
      })
    )
  })

  it('applies search filter', async () => {
    mockPrisma.tag.findMany.mockResolvedValue([])
    mockPrisma.tag.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /tags']
    await handler({ query: { page: '1', pageSize: '25', search: 'hike' } }, reply)

    expect(mockPrisma.tag.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          isDeleted: false,
          OR: [
            { name: { contains: 'hike', mode: 'insensitive' } },
            { slug: { contains: 'hike', mode: 'insensitive' } },
            { translations: { some: { name: { contains: 'hike', mode: 'insensitive' } } } },
          ],
        },
      })
    )
  })

  it('filters to user-submitted tags when userSubmitted=true', async () => {
    mockPrisma.tag.findMany.mockResolvedValue([])
    mockPrisma.tag.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /tags']
    await handler(
      { query: { page: '1', pageSize: '25', search: '', userSubmitted: 'true' } },
      reply
    )

    expect(mockPrisma.tag.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { isDeleted: false, isUserCreated: true },
      })
    )
  })

  it('filters to admin-created tags when userSubmitted=false', async () => {
    mockPrisma.tag.findMany.mockResolvedValue([])
    mockPrisma.tag.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /tags']
    await handler(
      { query: { page: '1', pageSize: '25', search: '', userSubmitted: 'false' } },
      reply
    )

    expect(mockPrisma.tag.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { isDeleted: false, isUserCreated: false },
      })
    )
  })

  it('filters by submitting user when submittedBy is given', async () => {
    mockPrisma.tag.findMany.mockResolvedValue([])
    mockPrisma.tag.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /tags']
    await handler({ query: { submittedBy: 'u1' } }, reply)

    expect(mockPrisma.tag.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { isDeleted: false, createdBy: 'u1' },
      })
    )
  })

  it('handles errors gracefully', async () => {
    mockPrisma.tag.findMany.mockRejectedValueOnce(new Error('DB error'))

    const handler = fastify.routes['GET /tags']
    await handler({ query: { page: '1', pageSize: '25', search: '' } }, reply)

    expect(reply.statusCode).toBe(500)
    expect(reply.payload.success).toBe(false)
  })
})

describe('GET /tags/submitters', () => {
  it('returns users with at least one non-deleted tag, with their profile', async () => {
    const submitters = [
      { id: 'u1', profile: { id: 'p1', publicName: 'Alice' }, _count: { createdTags: 2 } },
    ]
    mockPrisma.user.findMany.mockResolvedValue(submitters)

    const handler = fastify.routes['GET /tags/submitters']
    await handler({}, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.submitters).toEqual(submitters)
    expect(mockPrisma.user.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { createdTags: { some: { isDeleted: false } } },
        select: expect.objectContaining({
          _count: { select: { createdTags: { where: { isDeleted: false } } } },
        }),
      })
    )
  })

  it('handles errors gracefully', async () => {
    mockPrisma.user.findMany.mockRejectedValueOnce(new Error('DB error'))

    const handler = fastify.routes['GET /tags/submitters']
    await handler({}, reply)

    expect(reply.statusCode).toBe(500)
  })
})

describe('PATCH /tags/:id', () => {
  it('updates tag fields', async () => {
    const updatedTag = {
      id: 'tag1',
      slug: 'hiking-updated',
      name: 'Hiking Updated',
      translations: [],
    }
    mockPrisma.tag.update.mockResolvedValue(updatedTag)

    const handler = fastify.routes['PATCH /tags/:id']
    await handler(
      { params: { id: 'tag1' }, body: { slug: 'hiking-updated', name: 'Hiking Updated' } },
      reply
    )

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(mockPrisma.tag.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'tag1' },
        data: expect.objectContaining({ slug: 'hiking-updated', name: 'Hiking Updated' }),
      })
    )
  })

  it('upserts translations', async () => {
    const updatedTag = {
      id: 'tag1',
      slug: 'hiking',
      translations: [{ locale: 'en', name: 'Hiking' }],
    }
    mockPrisma.tag.update.mockResolvedValue(updatedTag)

    const handler = fastify.routes['PATCH /tags/:id']
    await handler(
      {
        params: { id: 'tag1' },
        body: { translations: [{ locale: 'en', name: 'Hiking' }] },
      },
      reply
    )

    expect(reply.statusCode).toBe(200)
    expect(mockPrisma.tag.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          translations: {
            upsert: [
              {
                where: { tagId_locale: { tagId: 'tag1', locale: 'en' } },
                update: { name: 'Hiking' },
                create: { locale: 'en', name: 'Hiking' },
              },
            ],
          },
        }),
      })
    )
  })

  it('returns the full admin tag shape so the UI can update the row in place', async () => {
    mockPrisma.tag.update.mockResolvedValue({ id: 'tag1' })

    const handler = fastify.routes['PATCH /tags/:id']
    await handler({ params: { id: 'tag1' }, body: { name: 'Hiking' } }, reply)

    expect(mockPrisma.tag.update).toHaveBeenCalledWith(
      expect.objectContaining({
        include: expect.objectContaining({
          _count: { select: { profiles: true } },
          creator: { select: { profile: { select: { id: true, publicName: true } } } },
        }),
      })
    )
  })

  it('returns 400 when no valid fields provided', async () => {
    const handler = fastify.routes['PATCH /tags/:id']
    await handler({ params: { id: 'tag1' }, body: {} }, reply)

    expect(reply.statusCode).toBe(400)
  })

  it('handles errors gracefully', async () => {
    mockPrisma.tag.update.mockRejectedValueOnce(new Error('DB error'))

    const handler = fastify.routes['PATCH /tags/:id']
    await handler({ params: { id: 'tag1' }, body: { name: 'Test' } }, reply)

    expect(reply.statusCode).toBe(500)
  })
})

describe('POST /tags/merge', () => {
  it('merges loser tags into winner', async () => {
    mockPrisma.tagTranslation.findMany
      .mockResolvedValueOnce([{ locale: 'en' }]) // winner translations
      .mockResolvedValueOnce([{ id: 10, locale: 'hu', tagId: 'loser1' }]) // loser translations
    mockPrisma.tagTranslation.update.mockResolvedValue({})
    mockPrisma.$executeRawUnsafe.mockResolvedValue(0)
    mockPrisma.tag.updateMany.mockResolvedValue({ count: 1 })
    mockPrisma.tag.findUnique.mockResolvedValue({
      id: 'winner1',
      slug: 'hiking',
      translations: [
        { locale: 'en', name: 'Hiking' },
        { locale: 'hu', name: 'Túrázás' },
      ],
      _count: { profiles: 10 },
    })

    const handler = fastify.routes['POST /tags/merge']
    await handler({ body: { winnerTagId: 'winner1', loserTagIds: ['loser1'] } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.mergedCount).toBe(1)
    expect(reply.payload.tag.id).toBe('winner1')
  })

  /**
   * Association reassignment is hand-written SQL against the two implicit
   * join tables, so a new taggable relation is only carried across a merge if
   * it is added here too. Missing it would silently strip tags off content
   * with no error surfaced anywhere.
   *
   * The column order differs between the two tables: Prisma names implicit
   * join columns alphabetically by model, so the tag id sits in "B" for
   * _ProfileTags (Profile, Tag) but in "A" for _UserContentTags (Tag,
   * UserContent).
   */
  it('reassigns both profile and user-content associations to the winner', async () => {
    mockPrisma.tagTranslation.findMany.mockResolvedValueOnce([]).mockResolvedValueOnce([])
    mockPrisma.$executeRawUnsafe.mockResolvedValue(0)
    mockPrisma.tag.updateMany.mockResolvedValue({ count: 1 })
    mockPrisma.tag.findUnique.mockResolvedValue({ id: 'winner1', _count: { profiles: 1 } })

    const handler = fastify.routes['POST /tags/merge']
    await handler({ body: { winnerTagId: 'winner1', loserTagIds: ['loser1'] } }, reply)

    expect(reply.statusCode).toBe(200)

    const statements = mockPrisma.$executeRawUnsafe.mock.calls.map((c: any[]) => c[0])
    const profileInsert = statements.find(
      (s: string) => s.includes('INSERT') && s.includes('_ProfileTags')
    )
    const contentInsert = statements.find(
      (s: string) => s.includes('INSERT') && s.includes('_UserContentTags')
    )
    const contentDelete = statements.find(
      (s: string) => s.includes('DELETE') && s.includes('_UserContentTags')
    )

    expect(profileInsert).toBeDefined()
    expect(contentInsert).toBeDefined()
    expect(contentDelete).toBeDefined()

    // Tag id is the second column for _ProfileTags, the first for _UserContentTags.
    expect(profileInsert).toMatch(/SELECT\s+"A",\s*\$1/)
    expect(profileInsert).toMatch(/WHERE\s+"B"\s*=\s*ANY/)
    expect(contentInsert).toMatch(/SELECT\s+\$1,\s*"B"/)
    expect(contentInsert).toMatch(/WHERE\s+"A"\s*=\s*ANY/)
    expect(contentDelete).toMatch(/WHERE\s+"A"\s*=\s*ANY/)

    for (const call of mockPrisma.$executeRawUnsafe.mock.calls) {
      if (String(call[0]).includes('INSERT')) {
        expect(call[1]).toBe('winner1')
        expect(call[2]).toEqual(['loser1'])
      }
    }
  })

  it('returns 400 when winnerTagId is missing', async () => {
    const handler = fastify.routes['POST /tags/merge']
    await handler({ body: { loserTagIds: ['a'] } }, reply)

    expect(reply.statusCode).toBe(400)
  })

  it('returns 400 when loserTagIds is empty', async () => {
    const handler = fastify.routes['POST /tags/merge']
    await handler({ body: { winnerTagId: 'a', loserTagIds: [] } }, reply)

    expect(reply.statusCode).toBe(400)
  })

  it('returns 400 when winner is in loserTagIds', async () => {
    const handler = fastify.routes['POST /tags/merge']
    await handler({ body: { winnerTagId: 'a', loserTagIds: ['a', 'b'] } }, reply)

    expect(reply.statusCode).toBe(400)
  })

  it('deletes duplicate translations instead of moving', async () => {
    mockPrisma.tagTranslation.findMany
      .mockResolvedValueOnce([{ locale: 'en' }]) // winner already has 'en'
      .mockResolvedValueOnce([{ id: 20, locale: 'en', tagId: 'loser1' }]) // loser also has 'en'
    mockPrisma.tagTranslation.delete.mockResolvedValue({})
    mockPrisma.$executeRawUnsafe.mockResolvedValue(0)
    mockPrisma.tag.updateMany.mockResolvedValue({ count: 1 })
    mockPrisma.tag.findUnique.mockResolvedValue({ id: 'winner1' })

    const handler = fastify.routes['POST /tags/merge']
    await handler({ body: { winnerTagId: 'winner1', loserTagIds: ['loser1'] } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(mockPrisma.tagTranslation.delete).toHaveBeenCalledWith({ where: { id: 20 } })
    expect(mockPrisma.tagTranslation.update).not.toHaveBeenCalled()
  })

  it('handles errors gracefully', async () => {
    mockPrisma.$transaction.mockRejectedValueOnce(new Error('DB error'))

    const handler = fastify.routes['POST /tags/merge']
    await handler({ body: { winnerTagId: 'winner1', loserTagIds: ['loser1'] } }, reply)

    expect(reply.statusCode).toBe(500)
  })
})

describe('POST /tags/translate', () => {
  it('translates text to target locales', async () => {
    mockTranslateText
      .mockResolvedValueOnce({ text: 'Wandern' })
      .mockResolvedValueOnce({ text: 'Túrázás' })

    const handler = fastify.routes['POST /tags/translate']
    await handler({ body: { text: 'Hiking', targetLocales: ['de', 'hu'] } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.translations).toEqual({ de: 'Wandern', hu: 'Túrázás' })
  })

  it('maps en to en-GB for DeepL', async () => {
    mockTranslateText.mockResolvedValueOnce({ text: 'Hiking' })

    const handler = fastify.routes['POST /tags/translate']
    await handler({ body: { text: 'Wandern', targetLocales: ['en'] } }, reply)

    expect(mockTranslateText).toHaveBeenCalledWith('Wandern', null, 'en-GB')
  })

  it('returns 400 when text or targetLocales missing', async () => {
    const handler = fastify.routes['POST /tags/translate']
    await handler({ body: {} }, reply)

    expect(reply.statusCode).toBe(400)
  })

  it('returns 503 when DEEPL_API_KEY is not configured', async () => {
    const originalKey = mockAppConfig.DEEPL_API_KEY
    mockAppConfig.DEEPL_API_KEY = ''

    const handler = fastify.routes['POST /tags/translate']
    await handler({ body: { text: 'Hiking', targetLocales: ['de'] } }, reply)

    expect(reply.statusCode).toBe(503)
    mockAppConfig.DEEPL_API_KEY = originalKey
  })

  it('handles DeepL errors gracefully', async () => {
    mockTranslateText.mockRejectedValueOnce(new Error('DeepL quota exceeded'))

    const handler = fastify.routes['POST /tags/translate']
    await handler({ body: { text: 'Hiking', targetLocales: ['de'] } }, reply)

    expect(reply.statusCode).toBe(500)
  })
})

describe('POST /messages', () => {
  // Helper: register a fake socket for `profileId` so the pre-check sees the
  // recipient as online and the WS broadcast runs.
  function bringOnline(profileId: string) {
    fastify.connections.set(profileId, new Set([{}]))
  }

  beforeEach(() => {
    mockAppConfig.ADMIN_PROFILE_ID = 'sys-sender'
    mockMessageService.resolveConversation.mockReset()
    mockMessageService.acceptConversationOnReply.mockReset()
    mockMessageService.promoteConversation.mockReset()
    mockMessageService.sendMessage.mockReset()
    mockComputeSendOutcome.mockReset()
    fastify.connections.clear()
  })

  it('returns 400 when profileIds is missing or empty', async () => {
    const handler = fastify.routes['POST /messages']
    await handler({ body: { content: 'hi' } }, reply)
    expect(reply.statusCode).toBe(400)

    const reply2 = new MockReply()
    await handler({ body: { profileIds: [], content: 'hi' } }, reply2)
    expect(reply2.statusCode).toBe(400)
  })

  it('returns 400 when content is empty', async () => {
    const handler = fastify.routes['POST /messages']
    await handler({ body: { profileIds: ['p1'], content: '   ' } }, reply)
    expect(reply.statusCode).toBe(400)
  })

  it('returns 503 when sender is not configured', async () => {
    mockAppConfig.ADMIN_PROFILE_ID = undefined as any
    const handler = fastify.routes['POST /messages']
    await handler({ body: { profileIds: ['p1'], content: 'hi' } }, reply)
    expect(reply.statusCode).toBe(503)
  })

  it('sends a message to every recipient and reports counts', async () => {
    mockMessageService.resolveConversation.mockResolvedValue({
      convo: { id: 'c1', status: 'INITIATED', initiatorProfileId: 'sys-sender' },
      wasCreated: true,
    })
    mockComputeSendOutcome.mockReturnValue('new_conversation')
    mockMessageService.sendMessage.mockResolvedValue({
      message: { id: 'm1' },
      isDuplicate: false,
    })
    // Both recipients online — exercises the broadcast path.
    bringOnline('p1')
    bringOnline('p2')

    const handler = fastify.routes['POST /messages']
    await handler({ body: { profileIds: ['p1', 'p2'], content: 'hello' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toMatchObject({ success: true, sent: 2, failed: 0 })
    expect(mockMessageService.resolveConversation).toHaveBeenCalledTimes(2)
    expect(mockMessageService.sendMessage).toHaveBeenCalledWith(
      expect.anything(),
      'c1',
      'sys-sender',
      'hello',
      'text/plain'
    )
    // System sender is never quarantined: computeSendOutcome must be called with
    // senderIsQuarantined=false so the bulk-send path never produces 'pending'.
    // Also assert isAdminBroadcast=true so the self-initiated INITIATED override
    // (#1377) is in effect — without it admins can't follow up to unanswered
    // welcome threads.
    for (const call of mockComputeSendOutcome.mock.calls) {
      expect(call[3]).toBe(false)
      expect(call[4]).toBe(true)
    }
    // WS broadcast fires once per successful recipient with the mapped DTO.
    expect(mockBroadcastToProfile).toHaveBeenCalledTimes(2)
    expect(mockBroadcastToProfile).toHaveBeenCalledWith(
      expect.anything(),
      'p1',
      expect.objectContaining({
        type: 'ws:new_message',
        payload: expect.objectContaining({ mapped: true }),
      })
    )
    expect(mockBroadcastToProfile).toHaveBeenCalledWith(
      expect.anything(),
      'p2',
      expect.objectContaining({ type: 'ws:new_message' })
    )
    expect(mockMessageService.acceptConversationOnReply).not.toHaveBeenCalled()
  })

  it('calls acceptConversationOnReply when outcome is accepted_on_reply', async () => {
    mockMessageService.resolveConversation.mockResolvedValue({
      convo: { id: 'c1', status: 'INITIATED', initiatorProfileId: 'p1' },
      wasCreated: false,
    })
    mockComputeSendOutcome.mockReturnValue('accepted_on_reply')
    mockMessageService.sendMessage.mockResolvedValue({
      message: { id: 'm1' },
      isDuplicate: false,
    })

    const handler = fastify.routes['POST /messages']
    await handler({ body: { profileIds: ['p1'], content: 'hello' } }, reply)

    expect(mockMessageService.acceptConversationOnReply).toHaveBeenCalledWith(
      expect.anything(),
      'c1'
    )
    expect(reply.payload).toMatchObject({ sent: 1, failed: 0 })
  })

  it('marks blocked recipients as failed but keeps sending to others', async () => {
    mockMessageService.resolveConversation
      .mockResolvedValueOnce({
        convo: { id: 'c1', status: 'BLOCKED', initiatorProfileId: 'p1' },
        wasCreated: false,
      })
      .mockResolvedValueOnce({
        convo: { id: 'c2', status: 'ACCEPTED', initiatorProfileId: 'sys-sender' },
        wasCreated: false,
      })
    mockComputeSendOutcome.mockReturnValueOnce('blocked').mockReturnValueOnce('reply')
    mockMessageService.sendMessage.mockResolvedValue({
      message: { id: 'm2' },
      isDuplicate: false,
    })
    bringOnline('ok-p')

    const handler = fastify.routes['POST /messages']
    await handler({ body: { profileIds: ['blocked-p', 'ok-p'], content: 'hello' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toMatchObject({ success: true, sent: 1, failed: 1 })
    expect(reply.payload.results).toEqual([
      { profileId: 'blocked-p', error: 'CONVERSATION_BLOCKED' },
      { profileId: 'ok-p', outcome: 'reply' },
    ])
    // sendMessage was only called once — for the non-blocked recipient
    expect(mockMessageService.sendMessage).toHaveBeenCalledTimes(1)
    // Likewise, only the non-blocked recipient gets a WS broadcast.
    expect(mockBroadcastToProfile).toHaveBeenCalledTimes(1)
    expect(mockBroadcastToProfile).toHaveBeenCalledWith(
      expect.anything(),
      'ok-p',
      expect.objectContaining({ type: 'ws:new_message' })
    )
  })

  it('skips WS broadcast when the message was deduplicated', async () => {
    mockMessageService.resolveConversation.mockResolvedValue({
      convo: { id: 'c1', status: 'ACCEPTED', initiatorProfileId: 'sys-sender' },
      wasCreated: false,
    })
    mockComputeSendOutcome.mockReturnValue('reply')
    // Same content sent twice within dedup window: service returns the prior
    // message and isDuplicate=true. The WS broadcast must NOT fire — the
    // recipient already got the original.
    mockMessageService.sendMessage.mockResolvedValue({
      message: { id: 'm1' },
      isDuplicate: true,
    })

    const handler = fastify.routes['POST /messages']
    await handler({ body: { profileIds: ['p1'], content: 'hello' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toMatchObject({ sent: 1, failed: 0 })
    expect(mockBroadcastToProfile).not.toHaveBeenCalled()
  })

  it('trims content before sending', async () => {
    mockMessageService.resolveConversation.mockResolvedValue({
      convo: { id: 'c1', status: 'INITIATED', initiatorProfileId: 'sys-sender' },
      wasCreated: true,
    })
    mockComputeSendOutcome.mockReturnValue('new_conversation')
    mockMessageService.sendMessage.mockResolvedValue({
      message: { id: 'm1' },
      isDuplicate: false,
    })

    const handler = fastify.routes['POST /messages']
    await handler({ body: { profileIds: ['p1'], content: '  hello world  ' } }, reply)

    expect(mockMessageService.sendMessage).toHaveBeenCalledWith(
      expect.anything(),
      'c1',
      'sys-sender',
      'hello world',
      'text/plain'
    )
  })

  it('deduplicates recipient IDs so each recipient is messaged once', async () => {
    mockMessageService.resolveConversation.mockResolvedValue({
      convo: { id: 'c1', status: 'INITIATED', initiatorProfileId: 'sys-sender' },
      wasCreated: true,
    })
    mockComputeSendOutcome.mockReturnValue('new_conversation')
    mockMessageService.sendMessage.mockResolvedValue({
      message: { id: 'm1' },
      isDuplicate: false,
    })

    const handler = fastify.routes['POST /messages']
    await handler({ body: { profileIds: ['p1', 'p1', 'p2', 'p1'], content: 'hi' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toMatchObject({ success: true, sent: 2, failed: 0 })
    expect(mockMessageService.resolveConversation).toHaveBeenCalledTimes(2)
  })

  it('reports the service SELF_CONVERSATION error for the configured sender profile', async () => {
    const { MessagingError } = await import('@/services/messaging.service')
    mockMessageService.resolveConversation.mockImplementation(async (_tx, from, to) => {
      if (from === to) throw new MessagingError('SELF_CONVERSATION' as any, 'self')
      return {
        convo: { id: 'c1', status: 'INITIATED', initiatorProfileId: 'sys-sender' },
        wasCreated: true,
      }
    })
    const handler = fastify.routes['POST /messages']
    await handler({ body: { profileIds: ['sys-sender', 'p1'], content: 'hi' } }, reply)

    expect(reply.payload.results).toEqual(
      expect.arrayContaining([{ profileId: 'sys-sender', error: 'SELF_CONVERSATION' }])
    )
  })

  // accept_and_promote_pending fires when a quarantined user previously sent into
  // the system sender's profile (creating a PENDING with the user as initiator,
  // system sender as silent recipient). The admin's bulk-send to that user must
  // promote the convo + add the system sender as a participant — exactly the
  // same handling as messaging.route.ts user-to-user.
  it('promotes + accepts when outcome is accept_and_promote_pending', async () => {
    mockMessageService.resolveConversation.mockResolvedValue({
      convo: { id: 'c1', status: 'PENDING', initiatorProfileId: 'p1' },
      wasCreated: false,
    })
    mockComputeSendOutcome.mockReturnValue('accept_and_promote_pending')
    mockMessageService.sendMessage.mockResolvedValue({
      message: { id: 'm1' },
      isDuplicate: false,
    })

    const handler = fastify.routes['POST /messages']
    await handler({ body: { profileIds: ['p1'], content: 'hello' } }, reply)

    // promote first, then accept — order matters because acceptConversationOnReply's
    // updateMany is guarded on status='INITIATED', which is the post-promote state.
    expect(mockMessageService.promoteConversation).toHaveBeenCalledWith(
      expect.anything(),
      'c1',
      'sys-sender'
    )
    expect(mockMessageService.acceptConversationOnReply).toHaveBeenCalledWith(
      expect.anything(),
      'c1'
    )
    expect(reply.payload).toMatchObject({ sent: 1, failed: 0 })
  })

  // Pre-check: if the recipient has no active WebSocket connections, skip the
  // broadcast entirely so we don't fire the warn-log inside broadcastToProfile.
  // Bulk-sends to mostly-offline audiences would otherwise generate hundreds of
  // warning lines — see #1382 review thread.
  it('skips WS broadcast when recipient has no active sockets (no log noise)', async () => {
    mockMessageService.resolveConversation.mockResolvedValue({
      convo: { id: 'c1', status: 'INITIATED', initiatorProfileId: 'sys-sender' },
      wasCreated: true,
    })
    mockComputeSendOutcome.mockReturnValue('new_conversation')
    mockMessageService.sendMessage.mockResolvedValue({
      message: { id: 'm1' },
      isDuplicate: false,
    })
    // No bringOnline() — recipient is offline.

    const handler = fastify.routes['POST /messages']
    await handler({ body: { profileIds: ['offline-p'], content: 'hello' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toMatchObject({ sent: 1, failed: 0 })
    expect(mockBroadcastToProfile).not.toHaveBeenCalled()
  })

  it('returns stable INTERNAL_ERROR code for non-MessagingError failures', async () => {
    mockMessageService.resolveConversation.mockRejectedValue(
      new Error('raw prisma error with sensitive details')
    )

    const handler = fastify.routes['POST /messages']
    await handler({ body: { profileIds: ['p1'], content: 'hi' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toMatchObject({ success: true, sent: 0, failed: 1 })
    expect(reply.payload.results).toEqual([{ profileId: 'p1', error: 'INTERNAL_ERROR' }])
  })
})

describe('GET /exit-surveys', () => {
  const answer = {
    id: 's1',
    reason: 'other',
    comment: 'Too quiet',
    createdAt: new Date('2026-11-01T10:00:00Z'),
  }

  beforeEach(() => {
    mockPrisma.accountDeletionFeedback.findMany.mockReset().mockResolvedValue([answer])
    mockPrisma.accountDeletionFeedback.count.mockReset().mockResolvedValue(1)
    mockPrisma.accountDeletionFeedback.groupBy.mockReset().mockResolvedValue([
      { reason: 'other', _count: { _all: 1 } },
      { reason: 'bad_experience', _count: { _all: 3 } },
    ])
  })

  it('lists answers newest first with zero-filled counts per reason', async () => {
    await fastify.routes['GET /exit-surveys']({ query: {} }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toEqual({
      success: true,
      surveys: [answer],
      total: 1,
      page: 1,
      pageSize: 25,
      counts: { technical_issue: 0, not_a_good_fit: 0, bad_experience: 3, other: 1 },
    })
    expect(mockPrisma.accountDeletionFeedback.findMany).toHaveBeenCalledWith({
      where: {},
      orderBy: { createdAt: 'desc' },
      skip: 0,
      take: 25,
    })
  })

  it('filters the list and total by reason but not the counts', async () => {
    await fastify.routes['GET /exit-surveys']({ query: { reason: 'other', page: '3' } }, reply)

    expect(mockPrisma.accountDeletionFeedback.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { reason: 'other' }, skip: 50 })
    )
    expect(mockPrisma.accountDeletionFeedback.count).toHaveBeenCalledWith({
      where: { reason: 'other' },
    })
    expect(mockPrisma.accountDeletionFeedback.groupBy).toHaveBeenCalledWith({
      by: ['reason'],
      _count: { _all: true },
    })
  })

  it('rejects an unknown reason', async () => {
    await fastify.routes['GET /exit-surveys']({ query: { reason: 'nope' } }, reply)

    expect(reply.statusCode).toBe(400)
    expect(mockPrisma.accountDeletionFeedback.findMany).not.toHaveBeenCalled()
  })

  it('returns 500 when the query fails', async () => {
    mockPrisma.accountDeletionFeedback.count.mockRejectedValue(new Error('db down'))

    await fastify.routes['GET /exit-surveys']({ query: {} }, reply)

    expect(reply.statusCode).toBe(500)
  })
})

describe('GET /trust-flags', () => {
  beforeEach(() => {
    // Reset the singleton so any new mock state takes effect.
    ;(ProfileTrustService as any).instance = null
  })

  it('returns flags + total with default pagination, active-only', async () => {
    mockPrisma.profileTrustFlag.findMany.mockResolvedValue([{ id: 'f1', profileId: 'p1' }])
    mockPrisma.profileTrustFlag.count.mockResolvedValue(1)

    const handler = fastify.routes['GET /trust-flags']
    await handler({ query: {} }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.flags).toHaveLength(1)
    expect(reply.payload.total).toBe(1)
    expect(mockPrisma.profileTrustFlag.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { clearedAt: null } })
    )
  })

  it('respects activeOnly=false to include cleared rows', async () => {
    mockPrisma.profileTrustFlag.findMany.mockResolvedValue([])
    mockPrisma.profileTrustFlag.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /trust-flags']
    await handler({ query: { activeOnly: 'false' } }, reply)

    const call = mockPrisma.profileTrustFlag.findMany.mock.calls[0][0]
    expect(call.where.clearedAt).toBeUndefined()
  })

  it('passes the reason filter through', async () => {
    mockPrisma.profileTrustFlag.findMany.mockResolvedValue([])
    mockPrisma.profileTrustFlag.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /trust-flags']
    await handler({ query: { reason: 'SPAM_BURST' } }, reply)

    const call = mockPrisma.profileTrustFlag.findMany.mock.calls[0][0]
    expect(call.where.reason).toBe('SPAM_BURST')
  })

  it('clamps pageSize to a sane upper bound', async () => {
    mockPrisma.profileTrustFlag.findMany.mockResolvedValue([])
    mockPrisma.profileTrustFlag.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /trust-flags']
    await handler({ query: { pageSize: '99999' } }, reply)

    expect(reply.payload.pageSize).toBe(100)
  })

  it('returns 400 on invalid reason', async () => {
    const handler = fastify.routes['GET /trust-flags']
    await handler({ query: { reason: 'BOGUS' } }, reply)
    expect(reply.statusCode).toBe(400)
    expect(mockPrisma.profileTrustFlag.findMany).not.toHaveBeenCalled()
  })

  it('treats empty reason= as "no filter"', async () => {
    mockPrisma.profileTrustFlag.findMany.mockResolvedValue([])
    mockPrisma.profileTrustFlag.count.mockResolvedValue(0)

    const handler = fastify.routes['GET /trust-flags']
    await handler({ query: { reason: '' } }, reply)

    expect(reply.statusCode).toBe(200)
    const call = mockPrisma.profileTrustFlag.findMany.mock.calls[0][0]
    expect(call.where.reason).toBeUndefined()
  })
})

describe('POST /trust-flags/:id/clear', () => {
  beforeEach(() => {
    ;(ProfileTrustService as any).instance = null
    vi.resetModules()
  })

  it('clears an admin-set flag and returns success', async () => {
    mockPrisma.profileTrustFlag.findUnique.mockResolvedValue({
      id: 'f1',
      profileId: 'p1',
      clearedAt: null,
      flaggedBy: 'admin:manual',
    })
    mockPrisma.profileTrustFlag.updateMany.mockResolvedValue({ count: 1 })

    const handler = fastify.routes['POST /trust-flags/:id/clear']
    await handler({ params: { id: 'f1' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(mockPrisma.profileTrustFlag.updateMany).toHaveBeenCalledWith({
      where: { id: 'f1', clearedAt: null },
      data: { clearedAt: expect.any(Date), clearedBy: 'admin:manual' },
    })
  })

  it('returns 404 when the flag is missing', async () => {
    mockPrisma.profileTrustFlag.findUnique.mockResolvedValue(null)

    const handler = fastify.routes['POST /trust-flags/:id/clear']
    await handler({ params: { id: 'missing' } }, reply)

    expect(reply.statusCode).toBe(404)
  })

  it('clears heuristic-set flags too', async () => {
    mockPrisma.profileTrustFlag.findUnique.mockResolvedValue({
      id: 'f1',
      profileId: 'p1',
      clearedAt: null,
      flaggedBy: 'heuristic:spam_burst',
    })
    mockPrisma.profileTrustFlag.updateMany.mockResolvedValue({ count: 1 })

    const handler = fastify.routes['POST /trust-flags/:id/clear']
    await handler({ params: { id: 'f1' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(mockPrisma.profileTrustFlag.updateMany).toHaveBeenCalled()
  })

  it('returns 409 when the flag is already cleared', async () => {
    mockPrisma.profileTrustFlag.findUnique.mockResolvedValue({
      id: 'f1',
      profileId: 'p1',
      clearedAt: new Date(),
      flaggedBy: 'admin:manual',
    })

    const handler = fastify.routes['POST /trust-flags/:id/clear']
    await handler({ params: { id: 'f1' } }, reply)

    expect(reply.statusCode).toBe(409)
  })
})

describe('POST /profiles/:id/flag', () => {
  beforeEach(() => {
    ;(ProfileTrustService as any).instance = null
  })

  it('creates a new admin flag with the provided note', async () => {
    mockPrisma.profileTrustFlag.findFirst.mockResolvedValue(null)
    const created = {
      id: 'f1',
      profileId: 'p1',
      flaggedBy: 'admin:manual',
      evidence: 'sketchy',
    }
    mockPrisma.profileTrustFlag.create.mockResolvedValue(created)

    const handler = fastify.routes['POST /profiles/:id/flag']
    await handler({ params: { id: 'p1' }, body: { note: 'sketchy' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.flag).toEqual(created)
  })

  it('is idempotent — returns the existing admin flag without creating', async () => {
    const existing = {
      id: 'f1',
      profileId: 'p1',
      flaggedBy: 'admin:manual',
      evidence: 'first',
    }
    mockPrisma.profileTrustFlag.findFirst.mockResolvedValue(existing)

    const handler = fastify.routes['POST /profiles/:id/flag']
    await handler({ params: { id: 'p1' }, body: { note: 'second' } }, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.flag).toEqual(existing)
    expect(mockPrisma.profileTrustFlag.create).not.toHaveBeenCalled()
  })

  it('returns 400 on empty note', async () => {
    const handler = fastify.routes['POST /profiles/:id/flag']
    await handler({ params: { id: 'p1' }, body: { note: '   ' } }, reply)
    expect(reply.statusCode).toBe(400)
  })

  it('returns 400 on note > 1000 chars', async () => {
    const handler = fastify.routes['POST /profiles/:id/flag']
    await handler({ params: { id: 'p1' }, body: { note: 'x'.repeat(1001) } }, reply)
    expect(reply.statusCode).toBe(400)
  })

  it('returns 400 when body is missing', async () => {
    const handler = fastify.routes['POST /profiles/:id/flag']
    await handler({ params: { id: 'p1' } }, reply)
    expect(reply.statusCode).toBe(400)
  })
})

describe('GET /message-templates', () => {
  it('returns templates ordered by type then locale', async () => {
    const rows = [
      {
        id: 't1',
        type: 'welcome',
        locale: 'en',
        content: 'hi',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
      {
        id: 't2',
        type: 'welcome',
        locale: 'hu',
        content: 'üdv',
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ]
    mockPrisma.messageTemplate.findMany.mockResolvedValueOnce(rows)

    const handler = fastify.routes['GET /message-templates']
    await handler({}, reply)

    expect(reply.statusCode).toBe(200)
    expect(reply.payload.success).toBe(true)
    expect(reply.payload.templates).toEqual(rows)
    expect(mockPrisma.messageTemplate.findMany).toHaveBeenCalledWith({
      orderBy: [{ type: 'asc' }, { locale: 'asc' }],
    })
  })

  it('returns 500 on db error', async () => {
    mockPrisma.messageTemplate.findMany.mockRejectedValueOnce(new Error('boom'))
    const handler = fastify.routes['GET /message-templates']
    await handler({}, reply)
    expect(reply.statusCode).toBe(500)
  })
})

describe('PATCH /message-templates/:id', () => {
  it('updates content and returns the updated row', async () => {
    const updated = {
      id: 't1',
      type: 'welcome',
      locale: 'en',
      content: 'new content',
      createdAt: new Date(),
      updatedAt: new Date(),
    }
    mockPrisma.messageTemplate.update.mockResolvedValueOnce(updated)

    const handler = fastify.routes['PATCH /message-templates/:id']
    await handler({ params: { id: 't1' }, body: { content: 'new content' } }, reply)

    expect(mockPrisma.messageTemplate.update).toHaveBeenCalledWith({
      where: { id: 't1' },
      data: { content: 'new content' },
    })
    expect(reply.statusCode).toBe(200)
    expect(reply.payload.template).toEqual(updated)
  })

  it('returns 400 when content is empty', async () => {
    const handler = fastify.routes['PATCH /message-templates/:id']
    await handler({ params: { id: 't1' }, body: { content: '   ' } }, reply)
    expect(reply.statusCode).toBe(400)
    expect(mockPrisma.messageTemplate.update).not.toHaveBeenCalled()
  })

  it('returns 404 when template does not exist', async () => {
    const { Prisma } = await import('@prisma/client')
    const err = new Prisma.PrismaClientKnownRequestError('not found', {
      code: 'P2025',
      clientVersion: 'test',
    })
    mockPrisma.messageTemplate.update.mockRejectedValueOnce(err)
    const handler = fastify.routes['PATCH /message-templates/:id']
    await handler({ params: { id: 'missing' }, body: { content: 'x' } }, reply)
    expect(reply.statusCode).toBe(404)
  })
})

describe('X-Admin-Authenticated header check', () => {
  it('returns 403 when header is missing', async () => {
    const hook = fastify.hooks['onRequest']?.[0]
    expect(hook).toBeDefined()

    const req = { headers: {} }
    await hook(req, reply)

    expect(reply.statusCode).toBe(403)
    expect(reply.payload.success).toBe(false)
    expect(reply.payload.message).toBe('Forbidden')
  })

  it('allows requests with X-Admin-Authenticated header', async () => {
    const hook = fastify.hooks['onRequest']?.[0]
    const req = { headers: { 'x-admin-authenticated': 'true' } }
    const freshReply = new MockReply()

    await hook(req, freshReply)

    // Hook does not override the default status code when allowing through
    expect(freshReply.statusCode).toBe(200)
  })
})

describe('child routes', () => {
  it('serves content moderation behind the admin header', async () => {
    const parent: any = { ...fastify, addHook: vi.fn(), register: vi.fn() }
    for (const verb of ['get', 'post', 'patch', 'delete']) parent[verb] = vi.fn()

    await adminRoutes(parent, {})

    expect(parent.register).toHaveBeenCalledWith(adminContentRoutes, { prefix: '/content' })
    expect(parent.addHook.mock.invocationCallOrder[0]).toBeLessThan(
      parent.register.mock.invocationCallOrder[0]!
    )
  })
})
