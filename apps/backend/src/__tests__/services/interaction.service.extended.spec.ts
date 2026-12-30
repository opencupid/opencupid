import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMockPrisma } from '../../test-utils/prisma'

let service: any
let mockPrisma: any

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

  vi.doMock('../../lib/prisma', () => ({ prisma: mockPrisma }))
  vi.doMock('../../services/restrictedPhotoGrant', () => ({
    pairEligibility: async () => () => false,
    withVisibleImages: (p: unknown) => p,
    grantSummaryImages: async (rows: unknown[]) => rows,
    grantSummaryImage: async (row: unknown) => row,
    grantMessageImages: async (messages: unknown[]) => messages,
    grantMessageImage: async (message: unknown) => message,
  }))
  vi.doMock('../../services/messaging.service', () => ({
    MessageService: { getInstance: () => ({ acceptConversationOnMatch: vi.fn() }) },
  }))

  const module = await import('../../services/interaction.service')
  ;(module.InteractionService as any).instance = undefined
  service = module.InteractionService.getInstance()
})

describe('InteractionService.like', () => {
  it('throws when liking yourself', async () => {
    await expect(service.like('p1', 'p1')).rejects.toThrow('Cannot like yourself')
  })
})

describe('InteractionService.unlike', () => {
  it('deletes like from prisma', async () => {
    mockPrisma.likedProfile.deleteMany.mockResolvedValue({ count: 1 })
    await service.unlike('p1', 'p2')
    expect(mockPrisma.likedProfile.deleteMany).toHaveBeenCalledWith({
      where: { fromId: 'p1', toId: 'p2' },
    })
  })
})

describe('InteractionService.pass', () => {
  it('throws when passing yourself', async () => {
    await expect(service.pass('p1', 'p1')).rejects.toThrow('Cannot pass yourself')
  })

  function mockPassTransaction(removedLikes: number) {
    const txMocks = {
      profile: { findUnique: vi.fn().mockResolvedValue({ id: 'p2' }) },
      likedProfile: { deleteMany: vi.fn().mockResolvedValue({ count: removedLikes }) },
      hiddenProfile: { upsert: vi.fn() },
    }
    mockPrisma.$transaction.mockImplementation(async (fn: any) => fn(txMocks))
    return txMocks
  }

  it('deletes only the smile sent by the person passing', async () => {
    const txMocks = mockPassTransaction(1)

    expect(await service.pass('p1', 'p2')).toEqual({ ownLikeRemoved: true })

    expect(txMocks.likedProfile.deleteMany).toHaveBeenCalledTimes(1)
    expect(txMocks.likedProfile.deleteMany).toHaveBeenCalledWith({
      where: { fromId: 'p1', toId: 'p2' },
    })
  })

  it('reports no removed smile when there was none', async () => {
    mockPassTransaction(0)

    expect(await service.pass('p1', 'p2')).toEqual({ ownLikeRemoved: false })
  })

  it('records the pass', async () => {
    const txMocks = mockPassTransaction(0)

    await service.pass('p1', 'p2')

    expect(txMocks.hiddenProfile.upsert).toHaveBeenCalledWith({
      where: { fromId_toId: { fromId: 'p1', toId: 'p2' } },
      update: {},
      create: { fromId: 'p1', toId: 'p2' },
    })
  })
})

describe('InteractionService.pass on someone who no longer exists', () => {
  it('is refused and writes nothing', async () => {
    mockPrisma.profile.findUnique.mockResolvedValue(null)

    expect(await service.pass('p1', 'p2')).toBeNull()

    expect(mockPrisma.likedProfile.deleteMany).not.toHaveBeenCalled()
    expect(mockPrisma.hiddenProfile.upsert).not.toHaveBeenCalled()
    expect(matchQueue.closeEntry).not.toHaveBeenCalled()
  })
})

describe('InteractionService.pass and the match queue', () => {
  it("locks the queue first and closes only the passer's entry", async () => {
    mockPrisma.profile.findUnique.mockResolvedValue({ id: 'p2' })
    mockPrisma.likedProfile.deleteMany.mockResolvedValue({ count: 0 })

    await service.pass('p1', 'p2')

    expect(matchQueue.lockMatchQueue).toHaveBeenCalledExactlyOnceWith(mockPrisma)
    expect(matchQueue.lockMatchQueue).toHaveBeenCalledBefore(mockPrisma.profile.findUnique)
    expect(matchQueue.lockMatchQueue).toHaveBeenCalledBefore(mockPrisma.likedProfile.deleteMany)
    expect(matchQueue.lockMatchQueue).toHaveBeenCalledBefore(mockPrisma.hiddenProfile.upsert)
    expect(matchQueue.closeEntry).toHaveBeenCalledExactlyOnceWith(mockPrisma, 'p1', 'p2')
    expect(matchQueue.reopenAfterSmile).not.toHaveBeenCalled()
  })
})

describe('InteractionService.unpass', () => {
  it('removes hidden profile entry', async () => {
    mockPrisma.hiddenProfile.deleteMany.mockResolvedValue({ count: 1 })
    await service.unpass('p1', 'p2')
    expect(mockPrisma.hiddenProfile.deleteMany).toHaveBeenCalledWith({
      where: { fromId: 'p1', toId: 'p2' },
    })
  })
})

describe('InteractionService.getLikesReceivedCount', () => {
  it('returns count from prisma', async () => {
    mockPrisma.likedProfile.count.mockResolvedValue(7)
    const count = await service.getLikesReceivedCount('p1')
    expect(count).toBe(7)
  })
})

describe('InteractionService.getLikesReceived', () => {
  it('excludes likes the recipient hid and exposes the like id', async () => {
    mockPrisma.likedProfile.findMany.mockResolvedValue([
      {
        id: 'like1',
        fromId: 'p2',
        from: { id: 'p2', publicName: 'Alice', profileImages: [] },
        isAnonymous: true,
        isNew: true,
        seenAt: null,
        createdAt: new Date('2025-01-01'),
      },
    ])
    const result = await service.getLikesReceived('p1')
    expect(mockPrisma.likedProfile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ toId: 'p1', hiddenByRecipientAt: null }),
      })
    )
    expect(result[0].id).toBe('like1')
    expect(result[0].profile).toBeNull()
  })

  it('tells which likes the recipient has seen', async () => {
    const like = {
      from: { id: 'p2', publicName: 'Alice', profileImages: [] },
      isAnonymous: true,
      isNew: true,
      createdAt: new Date('2025-01-01'),
    }
    mockPrisma.likedProfile.findMany.mockResolvedValue([
      { ...like, id: 'like1', seenAt: null },
      { ...like, id: 'like2', seenAt: new Date('2025-01-02') },
    ])
    const result = await service.getLikesReceived('p1')
    expect(result).toMatchObject([{ isSeen: false }, { isSeen: true }])
  })
})

describe('InteractionService.hideReceivedLike', () => {
  it('stamps a like received by the caller, also when already hidden (retries)', async () => {
    mockPrisma.likedProfile.updateMany.mockResolvedValue({ count: 1 })
    const hidden = await service.hideReceivedLike('p1', 'like1')
    expect(hidden).toBe(true)
    expect(mockPrisma.likedProfile.updateMany).toHaveBeenCalledWith({
      where: { id: 'like1', toId: 'p1' },
      data: { hiddenByRecipientAt: expect.any(Date) },
    })
  })

  it('returns false when no such like belongs to the caller', async () => {
    mockPrisma.likedProfile.updateMany.mockResolvedValue({ count: 0 })
    expect(await service.hideReceivedLike('p1', 'someone-elses-like')).toBe(false)
  })
})

describe('InteractionService.getLikesSent', () => {
  it('returns mapped edges', async () => {
    mockPrisma.likedProfile.findMany.mockResolvedValue([
      {
        to: { id: 'p2', publicName: 'Alice', profileImages: [] },
        createdAt: new Date('2025-01-01'),
      },
    ])
    const result = await service.getLikesSent('p1')
    expect(result).toHaveLength(1)
    expect(result[0].profile.id).toBe('p2')
    expect(result[0].isMatch).toBe(false)
  })
})

describe('InteractionService.getMatches', () => {
  it('returns matched edges with isNew filter', async () => {
    mockPrisma.likedProfile.findMany.mockResolvedValue([
      {
        to: { id: 'p2', publicName: 'Bob', profileImages: [] },
        createdAt: new Date('2025-01-01'),
      },
    ])
    const result = await service.getMatches('p1')
    expect(result).toHaveLength(1)
    expect(result[0].isMatch).toBe(true)
    expect(mockPrisma.likedProfile.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ isNew: true }),
      })
    )
  })
})

describe('InteractionService.getNewMatchesCount', () => {
  it('returns count of new matches', async () => {
    mockPrisma.likedProfile.count.mockResolvedValue(2)
    const count = await service.getNewMatchesCount('p1')
    expect(count).toBe(2)
    expect(mockPrisma.likedProfile.count).toHaveBeenCalledWith({
      where: {
        fromId: 'p1',
        to: { likesSent: { some: { toId: 'p1', seenAt: null } } },
        isNew: true,
      },
    })
  })
})

describe('InteractionService.markMatchesSeen', () => {
  // Only likes the profile received. A later call keeps the first time.
  it('marks the likes received from the listed matches and leaves isNew alone', async () => {
    mockPrisma.likedProfile.updateMany.mockResolvedValue({ count: 2 })
    await service.markMatchesSeen('p1', ['p2', 'p3'])
    expect(mockPrisma.likedProfile.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { fromId: { in: ['p2', 'p3'] }, toId: 'p1', seenAt: null },
      data: { seenAt: expect.any(Date) },
    })
  })
})

describe('InteractionService.markMatchAsSeen', () => {
  it('updates both directions', async () => {
    mockPrisma.likedProfile.updateMany.mockResolvedValue({ count: 2 })
    await service.markMatchAsSeen('p1', 'p2')
    expect(mockPrisma.likedProfile.updateMany).toHaveBeenCalledWith({
      where: {
        OR: [
          { fromId: 'p1', toId: 'p2', isNew: true },
          { fromId: 'p2', toId: 'p1', isNew: true },
        ],
      },
      data: { isNew: false },
    })
  })
})

describe('InteractionService.getHiddenProfileIds', () => {
  it('returns hidden profile IDs', async () => {
    mockPrisma.hiddenProfile.findMany.mockResolvedValue([{ toId: 'p2' }, { toId: 'p3' }])
    const ids = await service.getHiddenProfileIds('p1')
    expect(ids).toEqual(['p2', 'p3'])
  })
})
