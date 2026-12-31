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
