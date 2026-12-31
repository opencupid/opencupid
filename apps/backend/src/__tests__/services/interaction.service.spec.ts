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

const { setReaction } = vi.hoisted(() => ({ setReaction: vi.fn() }))
vi.mock('@/services/reaction.service', () => ({ setReaction }))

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

/** p1 smiles at p2, after the given decision about them. */
function mockLikeTransaction({ previous = 'NONE', matchId = null as string | null } = {}) {
  const tx = { profile: { findFirst: vi.fn().mockResolvedValue({ id: 'p2' }) } }
  setReaction.mockResolvedValue({ previous, matchId })
  mockPrisma.$transaction.mockImplementation(async (fn: (tx: any) => any) => fn(tx))
  mockPrisma.profile.findUniqueOrThrow.mockResolvedValue({ id: 'p', profileImages: [] })
  return tx
}

describe('InteractionService.like', () => {
  it.each([
    { previous: 'NONE', isNewLike: true },
    { previous: 'PASS', isNewLike: true },
    { previous: 'SMILE', isNewLike: false },
  ])('returns isNewLike: $isNewLike after $previous', async ({ previous, isNewLike }) => {
    mockLikeTransaction({ previous })
    expect((await service.like('p1', 'p2')).isNewLike).toBe(isNewLike)
  })

  it('accepts a waiting conversation when a match occurs', async () => {
    mockLikeTransaction({ matchId: 'their-smile' })
    await service.like('p1', 'p2')
    expect(mockMessageService.acceptConversationOnMatch).toHaveBeenCalledWith('p1', 'p2')
  })

  it('leaves conversations alone when no match occurs', async () => {
    mockLikeTransaction()
    await service.like('p1', 'p2')
    expect(mockMessageService.acceptConversationOnMatch).not.toHaveBeenCalled()
  })

  it.each([
    { matchId: null, isMatch: false },
    { matchId: 'their-smile', isMatch: true },
  ])('passes on the id of the match, if any ($matchId)', async ({ matchId, isMatch }) => {
    mockLikeTransaction({ matchId })
    expect(await service.like('p1', 'p2')).toMatchObject({ isMatch, matchId })
  })

  it.each([
    { conversation: { id: 'c1' }, unlisted: true },
    { conversation: null, unlisted: false },
  ])('takes the match off the inbox only if the two already talk ($unlisted)', async (c) => {
    mockLikeTransaction({ matchId: 'their-smile' })
    mockMessageService.acceptConversationOnMatch.mockResolvedValue(c.conversation)
    const unlist = vi.spyOn(service, 'closeMatch').mockResolvedValue(undefined)
    await service.like('p1', 'p2')
    expect(unlist).toHaveBeenCalledTimes(c.unlisted ? 1 : 0)
  })
})

describe('InteractionService.like and the match queue', () => {
  it('locks the queue first, closes the own entry and may bring the sender back', async () => {
    const tx = mockLikeTransaction()

    await service.like('p1', 'p2')

    expect(matchQueue.lockMatchQueue).toHaveBeenCalledExactlyOnceWith(tx)
    expect(matchQueue.lockMatchQueue).toHaveBeenCalledBefore(tx.profile.findFirst)
    expect(matchQueue.lockMatchQueue).toHaveBeenCalledBefore(setReaction)
    expect(matchQueue.closeEntry).toHaveBeenCalledExactlyOnceWith(tx, 'p1', 'p2')
    expect(matchQueue.reopenAfterSmile).toHaveBeenCalledExactlyOnceWith(tx, 'p1', 'p2')
  })

  it('does not bring the sender back for a repeated smile', async () => {
    const tx = mockLikeTransaction({ previous: 'SMILE' })

    await service.like('p1', 'p2')

    expect(matchQueue.closeEntry).toHaveBeenCalledExactlyOnceWith(tx, 'p1', 'p2')
    expect(matchQueue.reopenAfterSmile).not.toHaveBeenCalled()
  })

  it('leaves the queue alone when an earlier smile changes its anonymity', async () => {
    await service.updateLike('p1', 'p2', { isAnonymous: false })

    // A pass has no anonymity to change, so the row must still be a smile
    expect(mockPrisma.reaction.update).toHaveBeenCalledExactlyOnceWith({
      where: { fromId_toId: { fromId: 'p1', toId: 'p2' }, kind: 'SMILE' },
      data: { isAnonymous: false },
    })
    for (const fn of Object.values(matchQueue)) expect(fn).not.toHaveBeenCalled()
  })
})
