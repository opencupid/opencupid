import { describe, it, expect, beforeEach, vi } from 'vitest'
import { statusFlags } from '../../services/profileMatch.service'
import { createMockPrisma } from '../../test-utils/prisma'

let service: any
let mockPrisma: any

vi.mock('@/services/matchQueue.service', () => ({
  lockMatchQueue: vi.fn(),
  closeEntry: vi.fn(),
  reopenAfterSmile: vi.fn(),
}))

beforeEach(async () => {
  vi.resetModules()
  vi.clearAllMocks()
  mockPrisma = createMockPrisma()

  vi.doMock('../../lib/prisma', () => ({ prisma: mockPrisma }))
  vi.doMock('../../services/restrictedPhotoGrant', () => ({
    pairEligibility: async () => () => false,
    withVisibleImages: (p: unknown) => p,
  }))
  vi.doMock('../../services/messaging.service', () => ({
    MessageService: { getInstance: () => ({ acceptConversationOnMatch: vi.fn() }) },
  }))

  const module = await import('../../services/interaction.service')
  ;(module.InteractionService as any).instance = undefined
  service = module.InteractionService.getInstance()
})

const row = (
  id: string,
  o: { match?: boolean; anonymous?: boolean; day?: number; seen?: boolean } = {}
) => ({
  id,
  fromId: `p-${id}`,
  isAnonymous: o.anonymous ?? false,
  seenAt: o.seen ? new Date() : null,
  createdAt: new Date(2026, 0, o.day ?? 1),
  from: {
    id: `p-${id}`,
    publicName: id,
    profileImages: [],
    likesReceived: o.match ? [{ id: 'mine' }] : [],
  },
})

describe('InteractionService.getInbox', () => {
  it('orders matches, named smiles, anonymous smiles, newest first within each', async () => {
    mockPrisma.likedProfile.findMany.mockResolvedValue([
      row('anon', { anonymous: true, day: 9 }),
      row('namedOld', { day: 2 }),
      row('namedNew', { day: 3 }),
      row('match', { match: true, day: 1 }),
    ])
    const items = await service.getInbox('me', true)
    expect(items.map((i: any) => i.id)).toEqual(['match', 'namedNew', 'namedOld', 'anon'])
    expect(items.map((i: any) => i.kind)).toEqual(['match', 'smile', 'smile', 'smile'])
  })

  it('gives an anonymous smile nothing that identifies the sender', async () => {
    mockPrisma.likedProfile.findMany.mockResolvedValue([row('a', { anonymous: true })])
    expect(await service.getInbox('me', true)).toEqual([
      { id: 'a', kind: 'smile', profile: null, isSeen: false },
    ])
  })

  it('names the other person in a match, even if their smile was anonymous', async () => {
    mockPrisma.likedProfile.findMany.mockResolvedValue([
      row('a', { anonymous: true, match: true, seen: true }),
    ])
    expect(await service.getInbox('me', true)).toMatchObject([
      { kind: 'match', profile: { id: 'p-a' }, isSeen: true },
    ])
  })

  const received = {
    toId: 'me',
    hiddenByRecipientAt: null,
    from: { likesReceived: { none: { fromId: 'me' } } },
  }
  const notBlocked = {
    blockedProfiles: { none: { id: 'me' } },
    blockedByProfiles: { none: { id: 'me' } },
  }
  // A block, by either of the two, must not make an anonymous smile vanish: that
  // would tell who sent it.
  const smiles = { ...received, OR: [{ isAnonymous: true }, { from: notBlocked }] }
  // No hiddenByRecipientAt here: a hidden smile that was returned is a listed match.
  const matches = {
    isNew: true,
    from: { likesReceived: { some: { fromId: 'me' } }, ...notBlocked },
  }

  it.each([
    { includeSmiles: true, OR: [smiles, matches] },
    { includeSmiles: false, OR: [matches] },
  ])('with includeSmiles $includeSmiles, selects the right rows', async ({ includeSmiles, OR }) => {
    mockPrisma.likedProfile.findMany.mockResolvedValue([])
    await service.getInbox('me', includeSmiles)
    expect(mockPrisma.likedProfile.findMany.mock.calls[0][0].where).toEqual({
      toId: 'me',
      from: statusFlags,
      OR,
    })
  })
})

describe('InteractionService.markInboxSeen', () => {
  it('marks the given smiles the caller received that are still unseen', async () => {
    await service.markInboxSeen('p1', ['like1', 'like2'])
    expect(mockPrisma.likedProfile.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: { in: ['like1', 'like2'] }, toId: 'p1', seenAt: null },
      data: { seenAt: expect.any(Date) },
    })
  })
})

describe('InteractionService.hideInboxItem', () => {
  it('stamps a smile received by the caller, also when already hidden (retries)', async () => {
    mockPrisma.likedProfile.updateMany.mockResolvedValue({ count: 1 })
    expect(await service.hideInboxItem('p1', 'like1')).toBe(true)
    expect(mockPrisma.likedProfile.updateMany).toHaveBeenCalledWith({
      where: { id: 'like1', toId: 'p1' },
      data: { hiddenByRecipientAt: expect.any(Date) },
    })
  })

  it('returns false when no such smile belongs to the caller', async () => {
    mockPrisma.likedProfile.updateMany.mockResolvedValue({ count: 0 })
    expect(await service.hideInboxItem('p1', 'someone-elses-like')).toBe(false)
  })
})
