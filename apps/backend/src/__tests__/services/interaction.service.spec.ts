import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMockPrisma } from '../../test-utils/prisma'

let service: any
let mockPrisma: any
let mockMessageService: any

const matchQueue = vi.hoisted(() => ({
  lockMatchQueue: vi.fn(),
  closeEntry: vi.fn(),
  reopenAfterSmile: vi.fn(),
}))
vi.mock('@/services/matchQueue.service', () => matchQueue)

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  mockPrisma = createMockPrisma()

  // Mock MessageService
  mockMessageService = {
    acceptConversationOnMatch: vi.fn(),
  }

  vi.doMock('../../lib/prisma', () => ({ prisma: mockPrisma }))
  vi.doMock('../../services/restrictedPhotoGrant', () => ({
    pairEligibility: async () => () => false,
    withVisibleImages: (p: unknown) => p,
    grantSummaryImages: async (rows: unknown[]) => rows,
    grantSummaryImage: async (row: unknown) => row,
    grantMessageImages: async (messages: unknown[]) => messages,
    grantMessageImage: async (message: unknown) => message,
  }))
  vi.doMock('../../services/profileMatch.service', () => ({
    ProfileMatchService: {
      getInstance: () => ({ areProfilesMutuallyCompatible: async () => true }),
    },
  }))
  vi.doMock('../../services/messaging.service', () => ({
    MessageService: {
      getInstance: () => mockMessageService,
    },
  }))

  const module = await import('../../services/interaction.service')
  ;(module.InteractionService as any).instance = undefined
  service = module.InteractionService.getInstance()
})

describe('InteractionService.like', () => {
  it('returns isNewLike: true on first like', async () => {
    const fromId = 'user1'
    const toId = 'user2'

    mockPrisma.$transaction.mockImplementation(async (fn: (tx: any) => any) => {
      const result = await fn({
        profile: { findFirst: vi.fn().mockResolvedValue({ id: toId }) },
        hiddenProfile: { deleteMany: vi.fn() },
        likedProfile: {
          findUnique: vi.fn().mockResolvedValue(null), // no existing like
          upsert: vi.fn().mockResolvedValue({ fromId, toId, createdAt: new Date() }),
        },
      })
      return result
    })

    mockPrisma.profile.findUniqueOrThrow
      .mockResolvedValueOnce({ id: toId, profileImages: [] })
      .mockResolvedValueOnce({ id: fromId, profileImages: [] })
    mockPrisma.likedProfile.findUnique.mockResolvedValue(null)

    const result = await service.like(fromId, toId)
    expect(result.isNewLike).toBe(true)
  })

  it('returns isNewLike: false on replay like', async () => {
    const fromId = 'user1'
    const toId = 'user2'

    mockPrisma.$transaction.mockImplementation(async (fn: (tx: any) => any) => {
      const result = await fn({
        profile: { findFirst: vi.fn().mockResolvedValue({ id: toId }) },
        hiddenProfile: { deleteMany: vi.fn() },
        likedProfile: {
          findUnique: vi.fn().mockResolvedValue({ fromId, toId, createdAt: new Date() }), // already exists
          upsert: vi.fn().mockResolvedValue({ fromId, toId, createdAt: new Date() }),
        },
      })
      return result
    })

    mockPrisma.profile.findUniqueOrThrow
      .mockResolvedValueOnce({ id: toId, profileImages: [] })
      .mockResolvedValueOnce({ id: fromId, profileImages: [] })
    mockPrisma.likedProfile.findUnique.mockResolvedValue(null)

    const result = await service.like(fromId, toId)
    expect(result.isNewLike).toBe(false)
  })

  it('calls acceptConversationOnMatch when a match occurs', async () => {
    const fromId = 'user1'
    const toId = 'user2'

    // Mock the transaction to return a like
    mockPrisma.$transaction.mockImplementation(async (fn: (tx: any) => any) => {
      const result = await fn({
        profile: { findFirst: vi.fn().mockResolvedValue({ id: toId }) },
        hiddenProfile: { deleteMany: vi.fn() },
        likedProfile: {
          findUnique: vi.fn().mockResolvedValue(null),
          upsert: vi.fn().mockResolvedValue({
            fromId,
            toId,
            createdAt: new Date(),
          }),
        },
      })
      return result
    })

    // Mock profile fetches
    mockPrisma.profile.findUniqueOrThrow
      .mockResolvedValueOnce({ id: toId, profileImages: [] })
      .mockResolvedValueOnce({ id: fromId, profileImages: [] })

    // Mock finding a mutual like (indicating a match)
    mockPrisma.likedProfile.findUnique.mockResolvedValue({
      fromId: toId,
      toId: fromId,
    })

    await service.like(fromId, toId)

    expect(mockMessageService.acceptConversationOnMatch).toHaveBeenCalledWith(fromId, toId)
  })

  it('does not call acceptConversationOnMatch when no match occurs', async () => {
    const fromId = 'user1'
    const toId = 'user2'

    // Mock the transaction to return a like
    mockPrisma.$transaction.mockImplementation(async (fn: (tx: any) => any) => {
      const result = await fn({
        profile: { findFirst: vi.fn().mockResolvedValue({ id: toId }) },
        hiddenProfile: { deleteMany: vi.fn() },
        likedProfile: {
          findUnique: vi.fn().mockResolvedValue(null),
          upsert: vi.fn().mockResolvedValue({
            fromId,
            toId,
            createdAt: new Date(),
          }),
        },
      })
      return result
    })

    // Mock profile fetches
    mockPrisma.profile.findUniqueOrThrow
      .mockResolvedValueOnce({ id: toId, profileImages: [] })
      .mockResolvedValueOnce({ id: fromId, profileImages: [] })

    // Mock no mutual like (no match)
    mockPrisma.likedProfile.findUnique.mockResolvedValue(null)

    await service.like(fromId, toId)

    expect(mockMessageService.acceptConversationOnMatch).not.toHaveBeenCalled()
  })
})

describe('InteractionService.like and the match queue', () => {
  function mockLikeTransaction(existing: object | null) {
    const like = { fromId: 'p1', toId: 'p2', createdAt: new Date() }
    const tx = {
      profile: { findFirst: vi.fn().mockResolvedValue({ id: 'p2' }) },
      hiddenProfile: { deleteMany: vi.fn() },
      likedProfile: {
        findUnique: vi.fn().mockResolvedValue(existing),
        upsert: vi.fn().mockResolvedValue(like),
      },
    }
    mockPrisma.$transaction.mockImplementation(async (fn: (tx: any) => any) => fn(tx))
    mockPrisma.profile.findUniqueOrThrow.mockResolvedValue({ id: 'p', profileImages: [] })
    return tx
  }

  it('locks the queue first, closes the own entry and may bring the sender back', async () => {
    const tx = mockLikeTransaction(null)

    await service.like('p1', 'p2')

    expect(matchQueue.lockMatchQueue).toHaveBeenCalledExactlyOnceWith(tx)
    expect(matchQueue.lockMatchQueue).toHaveBeenCalledBefore(tx.profile.findFirst)
    expect(matchQueue.lockMatchQueue).toHaveBeenCalledBefore(tx.hiddenProfile.deleteMany)
    expect(matchQueue.lockMatchQueue).toHaveBeenCalledBefore(tx.likedProfile.findUnique)
    expect(matchQueue.closeEntry).toHaveBeenCalledExactlyOnceWith(tx, 'p1', 'p2')
    expect(matchQueue.reopenAfterSmile).toHaveBeenCalledExactlyOnceWith(tx, 'p1', 'p2')
  })

  it('does not bring the sender back for a repeated smile', async () => {
    const tx = mockLikeTransaction({ fromId: 'p1', toId: 'p2' })

    await service.like('p1', 'p2')

    expect(matchQueue.closeEntry).toHaveBeenCalledExactlyOnceWith(tx, 'p1', 'p2')
    expect(matchQueue.reopenAfterSmile).not.toHaveBeenCalled()
  })

  it('leaves the queue alone when an earlier smile changes its anonymity', async () => {
    mockPrisma.likedProfile.update = vi.fn().mockResolvedValue({ createdAt: new Date() })
    mockPrisma.profile.findUniqueOrThrow.mockResolvedValue({ id: 'p', profileImages: [] })

    await service.updateLike('p1', 'p2', { isAnonymous: false })

    for (const fn of Object.values(matchQueue)) expect(fn).not.toHaveBeenCalled()
  })
})

describe('InteractionService.markReceivedLikesSeen', () => {
  // Another profile's ids match nothing, and a second report keeps the first time.
  it('marks only unseen likes that the profile received', async () => {
    mockPrisma.likedProfile.updateMany.mockResolvedValue({ count: 0 })

    await service.markReceivedLikesSeen('me', ['l1', 'someone-elses'])

    expect(mockPrisma.likedProfile.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: { in: ['l1', 'someone-elses'] }, toId: 'me', seenAt: null },
      data: { seenAt: expect.any(Date) },
    })
  })
})
