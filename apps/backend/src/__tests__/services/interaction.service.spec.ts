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

const mine = { fromId: 'p1', toId: 'p2' }
const theirs = { fromId: 'p2', toId: 'p1' }

/** p1 smiles at p2. `existing` is p1's earlier smile, `returned` the one p2 sent. */
function mockLikeTransaction(existing: object | null, returned: object | null = null) {
  const tx = {
    profile: { findFirst: vi.fn().mockResolvedValue({ id: 'p2' }) },
    hiddenProfile: { deleteMany: vi.fn() },
    likedProfile: {
      findUnique: vi.fn(async ({ where }: any) =>
        where.fromId_toId.fromId === 'p1' ? existing : returned
      ),
      upsert: vi.fn().mockResolvedValue({ ...mine, createdAt: new Date() }),
      updateMany: vi.fn(),
    },
  }
  mockPrisma.$transaction.mockImplementation(async (fn: (tx: any) => any) => fn(tx))
  mockPrisma.profile.findUniqueOrThrow.mockResolvedValue({ id: 'p', profileImages: [] })
  return tx
}

describe('InteractionService.like', () => {
  it.each([
    { name: 'a first smile', existing: null, isNewLike: true },
    { name: 'a repeated smile', existing: mine, isNewLike: false },
  ])('returns isNewLike: $isNewLike for $name', async ({ existing, isNewLike }) => {
    mockLikeTransaction(existing)
    expect((await service.like('p1', 'p2')).isNewLike).toBe(isNewLike)
  })

  it('accepts a waiting conversation when a match occurs', async () => {
    mockLikeTransaction(null, theirs)
    await service.like('p1', 'p2')
    expect(mockMessageService.acceptConversationOnMatch).toHaveBeenCalledWith('p1', 'p2')
  })

  it('leaves conversations alone when no match occurs', async () => {
    mockLikeTransaction(null)
    await service.like('p1', 'p2')
    expect(mockMessageService.acceptConversationOnMatch).not.toHaveBeenCalled()
  })

  it('marks the returned smile as seen, since the viewer gets the match pop-up', async () => {
    const tx = mockLikeTransaction(null, theirs)
    expect((await service.like('p1', 'p2')).isMatch).toBe(true)
    expect(tx.likedProfile.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { fromId: 'p2', toId: 'p1', seenAt: null },
      data: { seenAt: expect.any(Date) },
    })
  })

  it.each([
    ['a first smile', null, null],
    ['a smile repeated after the match', mine, theirs],
  ])('marks nothing as seen for %s', async (_case, existing, returned) => {
    const tx = mockLikeTransaction(existing, returned)
    await service.like('p1', 'p2')
    expect(tx.likedProfile.updateMany).not.toHaveBeenCalled()
  })

  it.each([
    { conversation: { id: 'c1' }, unlisted: true },
    { conversation: null, unlisted: false },
  ])('takes the match off the inbox only if the two already talk ($unlisted)', async (c) => {
    mockLikeTransaction(null, theirs)
    mockMessageService.acceptConversationOnMatch.mockResolvedValue(c.conversation)
    const unlist = vi.spyOn(service, 'markMatchAsSeen').mockResolvedValue(undefined)
    await service.like('p1', 'p2')
    expect(unlist).toHaveBeenCalledTimes(c.unlisted ? 1 : 0)
  })
})

describe('InteractionService.like and the match queue', () => {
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
    const tx = mockLikeTransaction(mine)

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
