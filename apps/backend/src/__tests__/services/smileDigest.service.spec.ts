import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockPrisma } from '../../test-utils/prisma'

const { holder, mockLogger, mockNotifyLoadedUser } = vi.hoisted(() => ({
  holder: { prisma: null as any },
  mockLogger: { info: vi.fn(), error: vi.fn() },
  mockNotifyLoadedUser: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({
  get prisma() {
    return holder.prisma
  },
}))
vi.mock('@/lib/logger', () => ({ logger: mockLogger }))
vi.mock('@/services/notifier.service', () => ({
  notifierService: { notifyLoadedUser: mockNotifyLoadedUser },
}))
vi.mock('@/services/interaction.service', () => ({
  receivedLikesWhere: (toId: string) => ({ toId, from: { likesReceived: 'not returned' } }),
}))
vi.mock('@/services/profileMatch.service', () => ({ statusFlags: { isActive: true } }))

import { sendSmileDigests } from '@/services/smileDigest.service'

const NOW = new Date('2026-12-30T09:00:05Z')

const candidate = (id: string) => ({ id, user: { id: `user-${id}` } })
const smile = (id: string, overrides = {}) => ({
  id,
  isAnonymous: true,
  emailedAt: null,
  from: { publicName: 'Alice' },
  ...overrides,
})

let prisma: any

beforeEach(() => {
  vi.clearAllMocks()
  mockNotifyLoadedUser.mockReset().mockResolvedValue(undefined)
  prisma = holder.prisma = createMockPrisma()
  prisma.profile.findMany.mockResolvedValue([candidate('p1')])
})

describe('sendSmileDigests', () => {
  it('sends one email with the count, then marks exactly those smiles', async () => {
    prisma.likedProfile.findMany.mockResolvedValue([
      smile('l1'),
      smile('l2', { isAnonymous: false }),
    ])
    mockNotifyLoadedUser.mockImplementation(async () => {
      expect(prisma.likedProfile.updateMany).not.toHaveBeenCalled()
    })
    const onRecipient = vi.fn()

    expect(await sendSmileDigests(NOW, onRecipient)).toBe(1)

    // Several smiles name nobody.
    expect(mockNotifyLoadedUser).toHaveBeenCalledExactlyOnceWith(
      { id: 'user-p1' },
      'new_like',
      { path: '/inbox', count: 2 },
      { dedupSuffix: '2026-12-30' }
    )
    expect(prisma.likedProfile.updateMany).toHaveBeenCalledExactlyOnceWith({
      where: { id: { in: ['l1', 'l2'] } },
      data: { emailedAt: NOW },
    })
    expect(onRecipient).toHaveBeenCalledExactlyOnceWith('p1', 2)
  })

  it.each([
    [false, { path: '/inbox', count: 1, name: 'Alice' }],
    [true, { path: '/matches', count: 1 }],
  ])('for a single smile with isAnonymous %s, sends %o', async (isAnonymous, args) => {
    prisma.likedProfile.findMany.mockResolvedValue([smile('l1', { isAnonymous })])

    await sendSmileDigests(NOW)

    expect(mockNotifyLoadedUser.mock.calls[0][2]).toEqual(args)
  })

  it('links several smiles to the match queue when all are anonymous', async () => {
    prisma.likedProfile.findMany.mockResolvedValue([smile('l1'), smile('l2')])

    await sendSmileDigests(NOW)

    expect(mockNotifyLoadedUser.mock.calls[0][2]).toEqual({ path: '/matches', count: 2 })
  })

  // The recipient's activity must play no part: a background tab keeps it recent,
  // and an active visit need not have shown the inbox.
  it('counts the smiles the inbox has not displayed, whatever the recipient last did', async () => {
    prisma.likedProfile.findMany.mockResolvedValue([])

    expect(await sendSmileDigests(NOW)).toBe(0)

    const { where } = prisma.likedProfile.findMany.mock.calls[0][0]
    expect(where).toMatchObject({
      toId: 'p1',
      seenAt: null,
      from: {
        likesReceived: 'not returned',
        isActive: true,
        blockedProfiles: { none: { id: 'p1' } },
        blockedByProfiles: { none: { id: 'p1' } },
      },
    })
    expect(where).not.toHaveProperty('createdAt')
    expect(prisma.profile.findMany.mock.calls[0][0].include).not.toHaveProperty('activitySummary')
    expect(mockNotifyLoadedUser).not.toHaveBeenCalled()
  })

  it('does not repeat an email until another smile arrives, then counts all unseen ones', async () => {
    const emailed = smile('l1', { emailedAt: new Date('2026-12-29T09:00:00Z') })
    prisma.likedProfile.findMany.mockResolvedValue([emailed])
    expect(await sendSmileDigests(NOW)).toBe(0)
    expect(mockNotifyLoadedUser).not.toHaveBeenCalled()

    prisma.likedProfile.findMany.mockResolvedValue([emailed, smile('l2')])
    expect(await sendSmileDigests(NOW)).toBe(1)
    expect(mockNotifyLoadedUser.mock.calls[0][2]).toMatchObject({ count: 2 })
  })

  it('leaves out people already emailed today or without notification emails', async () => {
    prisma.profile.findMany.mockResolvedValue([])

    await sendSmileDigests(NOW)

    const { where } = prisma.profile.findMany.mock.calls[0][0]
    expect(where).toMatchObject({ isActive: true, isDatingActive: true })
    expect(where.AND).toEqual([
      {
        user: {
          isActive: true,
          emailPreferences: { some: { scope: 'notifications', granted: true } },
        },
      },
      { likesReceived: { some: { emailedAt: null, seenAt: null, hiddenByRecipientAt: null } } },
      { likesReceived: { none: { emailedAt: { gte: new Date('2026-12-30T00:00:00Z') } } } },
    ])
  })

  it('emails the others when one recipient fails, then fails so that the job is retried', async () => {
    prisma.profile.findMany.mockResolvedValue(['p1', 'p2', 'p3'].map((id) => candidate(id)))
    prisma.likedProfile.findMany.mockResolvedValue([smile('l1')])
    mockNotifyLoadedUser.mockImplementation(async (user: { id: string }) => {
      if (user.id === 'user-p2') throw new Error('redis down')
    })

    await expect(sendSmileDigests(NOW)).rejects.toThrow('1 of 3 smile digests failed')

    expect(mockNotifyLoadedUser).toHaveBeenCalledTimes(3)
    expect(prisma.likedProfile.updateMany).toHaveBeenCalledTimes(2)
    expect(mockLogger.error).toHaveBeenCalledOnce()
  })
})
