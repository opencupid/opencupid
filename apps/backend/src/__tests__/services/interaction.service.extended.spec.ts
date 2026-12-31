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

const { setReaction } = vi.hoisted(() => ({ setReaction: vi.fn() }))
vi.mock('@/services/reaction.service', () => ({ setReaction }))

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

  it.each([
    { previous: 'SMILE', ownLikeRemoved: true },
    { previous: 'NONE', ownLikeRemoved: false },
    { previous: 'PASS', ownLikeRemoved: false },
  ])('records the pass; after $previous, ownLikeRemoved is $ownLikeRemoved', async (c) => {
    mockPrisma.profile.findUnique.mockResolvedValue({ id: 'p2' })
    setReaction.mockResolvedValue({ previous: c.previous, matchId: null })

    expect(await service.pass('p1', 'p2')).toEqual({ ownLikeRemoved: c.ownLikeRemoved })

    expect(setReaction).toHaveBeenCalledExactlyOnceWith(mockPrisma, 'p1', 'p2', { kind: 'PASS' })
  })
})

describe('InteractionService.pass on someone who no longer exists', () => {
  it('is refused and writes nothing', async () => {
    mockPrisma.profile.findUnique.mockResolvedValue(null)

    expect(await service.pass('p1', 'p2')).toBeNull()

    expect(setReaction).not.toHaveBeenCalled()
    expect(matchQueue.closeEntry).not.toHaveBeenCalled()
  })
})

describe('InteractionService.pass and the match queue', () => {
  it("locks the queue first and closes only the passer's entry", async () => {
    mockPrisma.profile.findUnique.mockResolvedValue({ id: 'p2' })
    setReaction.mockResolvedValue({ previous: 'NONE', matchId: null })

    await service.pass('p1', 'p2')

    expect(matchQueue.lockMatchQueue).toHaveBeenCalledExactlyOnceWith(mockPrisma)
    expect(matchQueue.lockMatchQueue).toHaveBeenCalledBefore(mockPrisma.profile.findUnique)
    expect(matchQueue.lockMatchQueue).toHaveBeenCalledBefore(setReaction)
    expect(matchQueue.closeEntry).toHaveBeenCalledExactlyOnceWith(mockPrisma, 'p1', 'p2')
    expect(matchQueue.reopenAfterSmile).not.toHaveBeenCalled()
  })
})

describe('InteractionService.closeMatch', () => {
  // One statement for both rows can deadlock with a pass
  it('closes both smiles of a match that is still open, one at a time', async () => {
    await service.closeMatch('p1', 'p2')
    expect(mockPrisma.reaction.updateMany.mock.calls).toEqual(
      [
        { fromId: 'p1', toId: 'p2' },
        { fromId: 'p2', toId: 'p1' },
      ].map((pair) => [
        {
          where: { ...pair, matchedAt: { not: null }, closedAt: null },
          data: { closedAt: expect.any(Date) },
        },
      ])
    )
    expect(mockPrisma.$transaction).not.toHaveBeenCalled()
  })
})
