import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMockPrisma } from '../../test-utils/prisma'
import { canSendMessageInConversation } from '../../services/messaging.service'

vi.mock('@prisma/client', () => ({ Prisma: {}, PrismaClient: class {} }))

const matchQueue = vi.hoisted(() => ({ lockMatchQueue: vi.fn(), closePair: vi.fn() }))
vi.mock('@/services/matchQueue.service', () => matchQueue)

let service: any
let mockPrisma: any

beforeEach(async () => {
  vi.resetModules()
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
  vi.doMock('../../lib/appconfig', () => ({
    appConfig: {
      ADMIN_PROFILE_ID: 'sys-sender',
      SITE_NAME: 'TestSite',
    },
  }))
  const module = await import('../../services/messaging.service')
  ;(module.MessageService as any).instance = undefined
  service = module.MessageService.getInstance()
})

describe('MessageService.sortProfilePair', () => {
  it('sorts profiles lexicographically', () => {
    const [a, b] = service.sortProfilePair('b', 'a')
    expect(a).toBe('a')
    expect(b).toBe('b')
  })
})

describe('MessageService.canSendMessageInConversation', () => {
  it('allows when no conversation', () => {
    expect(canSendMessageInConversation(null, 'p1')).toBe(true)
  })

  it('allows when accepted', () => {
    const convo: any = { status: 'ACCEPTED', initiatorProfileId: 'p1' }
    expect(canSendMessageInConversation(convo, 'p1')).toBe(true)
  })

  it('allows when initiated by other user', () => {
    const convo: any = { status: 'INITIATED', initiatorProfileId: 'other' }
    expect(canSendMessageInConversation(convo, 'p1')).toBe(true)
  })

  it('rejects when initiated by sender', () => {
    const convo: any = { status: 'INITIATED', initiatorProfileId: 'p1' }
    expect(canSendMessageInConversation(convo, 'p1')).toBe(false)
  })

  it.each([
    { status: 'INITIATED', recipient: 'sys-sender', allowed: true },
    { status: 'INITIATED', recipient: 'p2', allowed: false },
    { status: 'BLOCKED', recipient: 'sys-sender', allowed: false },
    { status: 'ARCHIVED', recipient: 'sys-sender', allowed: false },
  ])(
    'follow-up by the initiator to $recipient, $status: $allowed',
    async ({ status, recipient, allowed }) => {
      // Imported here to pick up the mocked ADMIN_PROFILE_ID.
      const { canSendMessageInConversation } = await import('../../services/messaging.service')
      const pair = { status, initiatorProfileId: 'p1' } as any
      expect(
        canSendMessageInConversation({ ...pair, profileAId: 'p1', profileBId: recipient }, 'p1')
      ).toBe(allowed)
      expect(
        canSendMessageInConversation({ ...pair, profileAId: recipient, profileBId: 'p1' }, 'p1')
      ).toBe(allowed)
    }
  )

  it('rejects when blocked', () => {
    const convo: any = { status: 'BLOCKED', initiatorProfileId: 'x' }
    expect(canSendMessageInConversation(convo, 'p1')).toBe(false)
  })

  it('rejects when archived (account deleted)', () => {
    const convo: any = { status: 'ARCHIVED', initiatorProfileId: null }
    expect(canSendMessageInConversation(convo, 'p1')).toBe(false)
  })

  it('rejects when initiated but initiatorProfileId is null (deleted account)', () => {
    const convo: any = { status: 'INITIATED', initiatorProfileId: null }
    expect(canSendMessageInConversation(convo, 'p1')).toBe(false)
  })
})

describe('MessageService.getConversationSummary', () => {
  it('queries prisma with correct args', async () => {
    mockPrisma.conversationParticipant.findFirst.mockResolvedValue({ id: 'cp' })
    const res = await service.getConversationSummary('c1', 'p1')
    expect(mockPrisma.conversationParticipant.findFirst).toHaveBeenCalled()
    const args = mockPrisma.conversationParticipant.findFirst.mock.calls[0][0]
    expect(args.where).toEqual({ conversationId: 'c1', profileId: 'p1' })
    for (const side of ['profileA', 'profileB']) {
      const images = args.include.conversation.include[side].include.profileImages
      expect(images).not.toHaveProperty('where')
      expect(images).not.toHaveProperty('take')
    }
    expect(res.id).toBe('cp')
  })
})

describe('MessageService.listMessagesForConversation', () => {
  it('fetches latest page in descending order and returns ascending payload', async () => {
    mockPrisma.message.findMany.mockResolvedValue([
      { id: 'm3', createdAt: new Date('2024-01-03') },
      { id: 'm2', createdAt: new Date('2024-01-02') },
    ])

    const result = await service.listMessagesForConversation('c1', 'p1')

    const args = mockPrisma.message.findMany.mock.calls[0][0]
    expect(args.where.conversationId).toBe('c1')
    expect(args.orderBy).toEqual({ createdAt: 'desc' })
    expect(args.take).toBe(11)
    expect(args.include.attachment).toBe(true)
    // Whole sender galleries and the pair: grantMessageImages picks what each pair may see.
    expect(args.include.sender.select.profileImages).not.toHaveProperty('where')
    expect(args.include.sender.select.profileImages).not.toHaveProperty('take')
    expect(args.include.conversation).toEqual({ select: { profileAId: true, profileBId: true } })
    expect(result.messages.map((m: any) => m.id)).toEqual(['m2', 'm3'])
    expect(result.hasMore).toBe(false)
    expect(result.nextCursor).toBeNull()
  })

  it('supports cursor pagination', async () => {
    mockPrisma.message.findMany.mockResolvedValue([
      { id: 'm9', createdAt: new Date('2024-01-09') },
      { id: 'm8', createdAt: new Date('2024-01-08') },
      { id: 'm7', createdAt: new Date('2024-01-07') },
    ])

    const result = await service.listMessagesForConversation('c1', 'p1', {
      cursor: 'm10',
      take: 2,
    })

    expect(mockPrisma.message.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        cursor: { id: 'm10' },
        skip: 1,
        take: 3,
      })
    )
    expect(result.messages.map((m: any) => m.id)).toEqual(['m8', 'm9'])
    expect(result.hasMore).toBe(true)
    expect(result.nextCursor).toBe('m8')
  })

  it('filters out messages from non-inbox-visible conversations (DISCARDED, BLOCKED)', async () => {
    // Defense in depth: even with a direct conversationId, messages from a
    // non-inbox-visible conversation must not be readable. The visibility
    // predicate is the same OR-shape as listConversationsForProfile.
    mockPrisma.message.findMany.mockResolvedValue([])
    await service.listMessagesForConversation('c1', 'p1')
    const args = mockPrisma.message.findMany.mock.calls[0][0]
    expect(args.where.conversation.OR).toBeDefined()
    expect(args.where.conversation.OR[0].status).toEqual({
      in: ['INITIATED', 'ACCEPTED', 'ARCHIVED'],
    })
    expect(args.where.conversation.OR[1]).toMatchObject({
      status: 'PENDING',
      initiatorProfileId: 'p1',
    })
  })

  it('requires viewer to be a participant (regression: cross-profile read protection)', async () => {
    // The route GET /:id is callable with any conversationId by any
    // authenticated user. listMessagesForConversation must therefore gate on
    // viewer participation in the predicate itself — the route does not check
    // it. This test locks in that the viewer-as-participant clause is part of
    // the multi-participant arm.
    mockPrisma.message.findMany.mockResolvedValue([])
    await service.listMessagesForConversation('c1', 'p1')
    const args = mockPrisma.message.findMany.mock.calls[0][0]
    const multiArm = args.where.conversation.OR[0]
    expect(multiArm.AND[0].participants.some.profileId).toBe('p1')
  })
})

describe('MessageService.markConversationRead', () => {
  it('updates participant lastReadAt', async () => {
    mockPrisma.conversationParticipant.update.mockResolvedValue({ id: 'cp' })
    await service.markConversationRead('c1', 'p1')
    expect(mockPrisma.conversationParticipant.update).toHaveBeenCalledWith({
      where: { profileId_conversationId: { profileId: 'p1', conversationId: 'c1' } },
      data: { lastReadAt: expect.any(Date) },
    })
  })
})

describe('MessageService.listConversationsForProfile', () => {
  it('queries prisma with correct filters', async () => {
    mockPrisma.conversationParticipant.findMany.mockResolvedValue([])
    await service.listConversationsForProfile('p1')
    const args = mockPrisma.conversationParticipant.findMany.mock.calls[0][0]
    expect(args.where.profileId).toBe('p1')
    // Blocklist clause lives inside the multi-participant OR arm's "other
    // participant" sub-clause (the second AND member).
    const multiArm = args.where.conversation.OR[0]
    expect(multiArm.AND[1].participants.some.profile.blockedProfiles.none.id).toBe('p1')
  })

  it('filters by inbox-visible status allowlist + PENDING sender bypass + viewer-participation gate', async () => {
    // Two-arm visibility:
    //   Arm 1 (multi-participant): status in allowlist AND viewer IS a
    //          participant AND another non-blocked participant exists.
    //   Arm 2 (sender PENDING): viewer is initiator (participation implied
    //          by PENDING construction).
    // Arm 1's viewer-participation clause is the access-control gate — must be
    // present so listMessagesForConversation (no outer participant filter)
    // can't be used to read someone else's messages by guessing conversationId.
    mockPrisma.conversationParticipant.findMany.mockResolvedValue([])
    await service.listConversationsForProfile('p1')
    const args = mockPrisma.conversationParticipant.findMany.mock.calls[0][0]
    expect(args.where.conversation.OR).toHaveLength(2)

    const multiArm = args.where.conversation.OR[0]
    expect(multiArm.status).toEqual({ in: ['INITIATED', 'ACCEPTED', 'ARCHIVED'] })
    // Viewer must be a participant (access-control gate)
    expect(multiArm.AND[0].participants.some.profileId).toBe('p1')
    // ...AND another non-blocked participant must exist
    expect(multiArm.AND[1].participants.some.profile.id).toEqual({ not: 'p1' })

    expect(args.where.conversation.OR[1]).toMatchObject({
      status: 'PENDING',
      initiatorProfileId: 'p1',
    })
  })

  it('orders archived conversations last, then by updatedAt desc without status grouping', async () => {
    mockPrisma.conversationParticipant.findMany.mockResolvedValue([])
    await service.listConversationsForProfile('p1')
    const args = mockPrisma.conversationParticipant.findMany.mock.calls[0][0]
    expect(args.orderBy).toEqual([
      { isArchived: 'asc' },
      { conversation: { updatedAt: 'desc' } },
      { conversationId: 'desc' },
    ])
  })

  const participantRows = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      conversationId: `c${i}`,
      isArchived: false,
      conversation: { updatedAt: new Date(2026, 0, 1, 0, 0, count - i) },
    }))

  it('returns a full first page with a cursor pointing at its last row', async () => {
    const rows = participantRows(21)
    mockPrisma.conversationParticipant.findMany.mockResolvedValue(rows)
    const page = await service.listConversationsForProfile('p1')
    const args = mockPrisma.conversationParticipant.findMany.mock.calls[0][0]
    expect(args.take).toBe(21)
    expect(args.where.OR).toBeUndefined()
    expect(page.conversations).toEqual(rows.slice(0, 20))
    expect(page.hasMore).toBe(true)
    expect(page.nextCursor).toEqual({
      isArchived: false,
      updatedAt: rows[19].conversation.updatedAt,
      conversationId: 'c19',
    })
  })

  it('reports no further page when the result fits in one page', async () => {
    const rows = participantRows(20)
    mockPrisma.conversationParticipant.findMany.mockResolvedValue(rows)
    const page = await service.listConversationsForProfile('p1')
    expect(page.conversations).toHaveLength(20)
    expect(page.hasMore).toBe(false)
    expect(page.nextCursor).toBeNull()
  })

  it('continues strictly after the cursor position, keeping the visibility filter', async () => {
    mockPrisma.conversationParticipant.findMany.mockResolvedValue([])
    const updatedAt = new Date('2026-01-02T03:04:05.678Z')
    await service.listConversationsForProfile('p1', {
      isArchived: false,
      updatedAt,
      conversationId: 'c19',
    })
    const args = mockPrisma.conversationParticipant.findMany.mock.calls[0][0]
    expect(args.where.OR).toEqual([
      { isArchived: false, conversation: { updatedAt: { lt: updatedAt } } },
      { isArchived: false, conversation: { updatedAt }, conversationId: { lt: 'c19' } },
      { isArchived: true },
    ])
    expect(args.where.profileId).toBe('p1')
    expect(args.where.conversation.OR).toHaveLength(2)
  })

  it('does not return to unarchived conversations once the cursor is among the archived', async () => {
    mockPrisma.conversationParticipant.findMany.mockResolvedValue([])
    const updatedAt = new Date('2026-01-02T03:04:05.678Z')
    await service.listConversationsForProfile('p1', {
      isArchived: true,
      updatedAt,
      conversationId: 'c19',
    })
    const args = mockPrisma.conversationParticipant.findMany.mock.calls[0][0]
    expect(args.where.OR).toEqual([
      { isArchived: true, conversation: { updatedAt: { lt: updatedAt } } },
      { isArchived: true, conversation: { updatedAt }, conversationId: { lt: 'c19' } },
    ])
  })
})

describe('MessageService.archiveConversation / unarchiveConversation', () => {
  it("archives only the caller's participation, marks it read, and skips when a newer message exists", async () => {
    const lastMessageAt = new Date('2026-01-02T03:04:05.678Z')
    await service.archiveConversation('c1', 'p1', lastMessageAt)
    expect(mockPrisma.conversationParticipant.updateMany).toHaveBeenCalledWith({
      where: {
        conversationId: 'c1',
        profileId: 'p1',
        conversation: { messages: { none: { createdAt: { gt: lastMessageAt } } } },
      },
      data: { isArchived: true, lastReadAt: expect.any(Date) },
    })
  })

  it('skips when any message exists and the client saw none', async () => {
    await service.archiveConversation('c1', 'p1', null)
    const args = mockPrisma.conversationParticipant.updateMany.mock.calls[0][0]
    expect(args.where.conversation).toEqual({ messages: { none: {} } })
  })

  it('reports whether a participant has archived the conversation', async () => {
    mockPrisma.conversationParticipant.findFirst.mockResolvedValueOnce({ id: 'cp1' })
    expect(await service.isConversationArchived('c1', 'p1')).toBe(true)
    mockPrisma.conversationParticipant.findFirst.mockResolvedValueOnce(null)
    expect(await service.isConversationArchived('c1', 'p1')).toBe(false)
  })

  it('unarchives without touching lastReadAt', async () => {
    await service.unarchiveConversation('c1', 'p1')
    expect(mockPrisma.conversationParticipant.updateMany).toHaveBeenCalledWith({
      where: { conversationId: 'c1', profileId: 'p1' },
      data: { isArchived: false },
    })
  })
})

describe('MessageService.hasUnreadConversations', () => {
  beforeEach(() => {
    mockPrisma.$queryRaw = vi.fn()
  })

  it('does not count archived conversations', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([])
    await service.hasUnreadConversations('p1')
    expect(mockPrisma.$queryRaw.mock.calls[0][0].join('?')).toContain('AND NOT cp."isArchived"')
  })

  it('is false without a visibility lookup when nothing is unread', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([])
    expect(await service.hasUnreadConversations('p1')).toBe(false)
    expect(mockPrisma.conversationParticipant.findFirst).not.toHaveBeenCalled()
  })

  it('is true when an unread candidate is visible in the inbox', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([{ conversationId: 'c1' }, { conversationId: 'c2' }])
    mockPrisma.conversationParticipant.findFirst.mockResolvedValue({ id: 'cp1' })
    expect(await service.hasUnreadConversations('p1')).toBe(true)
    const args = mockPrisma.conversationParticipant.findFirst.mock.calls[0][0]
    expect(args.where.profileId).toBe('p1')
    expect(args.where.conversationId).toEqual({ in: ['c1', 'c2'] })
    expect(args.where.conversation.OR).toHaveLength(2)
  })

  it('is false when every unread candidate is hidden from the inbox (e.g. blocked)', async () => {
    mockPrisma.$queryRaw.mockResolvedValue([{ conversationId: 'c1' }])
    mockPrisma.conversationParticipant.findFirst.mockResolvedValue(null)
    expect(await service.hasUnreadConversations('p1')).toBe(false)
  })
})

describe('MessageService.getInboxConversationSummary', () => {
  it('scopes the lookup to the viewer and the inbox visibility predicate', async () => {
    mockPrisma.conversationParticipant.findFirst.mockResolvedValue(null)
    await service.getInboxConversationSummary('c1', 'p1')
    const args = mockPrisma.conversationParticipant.findFirst.mock.calls[0][0]
    expect(args.where.conversationId).toBe('c1')
    expect(args.where.profileId).toBe('p1')
    expect(args.where.conversation.OR).toHaveLength(2)
    expect(args.where.conversation.OR[1]).toMatchObject({
      status: 'PENDING',
      initiatorProfileId: 'p1',
    })
  })
})

describe('MessageService.acceptConversationOnMatch', () => {
  it('returns null when no conversation exists', async () => {
    mockPrisma.conversation.findFirst.mockResolvedValue(null)
    const result = await service.acceptConversationOnMatch('p1', 'p2')
    expect(result).toBeNull()
    expect(mockPrisma.conversation.findFirst).toHaveBeenCalledWith({
      where: {
        profileAId: 'p1',
        profileBId: 'p2',
        status: { not: 'DISCARDED' },
      },
    })
  })

  it('promotes INITIATED to ACCEPTED via acceptConversationOnReply (no participant insert)', async () => {
    // INITIATED conversations already have both participants; only the status
    // transition is needed. Delegates to acceptConversationOnReply which does
    // a guarded INITIATED → ACCEPTED via updateMany.
    const existingConvo = {
      id: 'c1',
      status: 'INITIATED',
      initiatorProfileId: 'p1',
      profileAId: 'p1',
      profileBId: 'p2',
    }
    mockPrisma.conversation.findFirst.mockResolvedValue(existingConvo)
    mockPrisma.conversation.updateMany.mockResolvedValue({ count: 1 })
    mockPrisma.conversation.findUniqueOrThrow.mockResolvedValue({
      ...existingConvo,
      status: 'ACCEPTED',
    })

    const result = await service.acceptConversationOnMatch('p1', 'p2')

    expect(mockPrisma.conversation.updateMany).toHaveBeenCalledWith({
      where: { id: 'c1', status: 'INITIATED' },
      data: { status: 'ACCEPTED', updatedAt: expect.any(Date) },
    })
    expect(mockPrisma.conversationParticipant.createMany).not.toHaveBeenCalled()
    expect(result.status).toBe('ACCEPTED')
  })

  it('does not transition when status is already ACCEPTED', async () => {
    const existingConvo = { id: 'c1', status: 'ACCEPTED', profileAId: 'p1', profileBId: 'p2' }

    mockPrisma.conversation.findFirst.mockResolvedValue(existingConvo)

    const result = await service.acceptConversationOnMatch('p1', 'p2')

    expect(mockPrisma.conversation.updateMany).not.toHaveBeenCalled()
    expect(mockPrisma.conversationParticipant.createMany).not.toHaveBeenCalled()
    expect(result).toBe(existingConvo)
  })

  it('promotes PENDING to ACCEPTED in two steps and adds the missing recipient participant', async () => {
    // Mirror of the message-reply path's "mutual engagement promotes PENDING"
    // semantic (see decision record in messaging.stateMachine.ts). A reciprocal
    // like is the same legitimacy signal as a reply — quarantine should not
    // trap a held conversation once both parties have signaled engagement.
    //
    // Implementation delegates to promoteConversation (PENDING → INITIATED +
    // recipient participant insert) followed by acceptConversationOnReply
    // (INITIATED → ACCEPTED). Same composition as the accept_and_promote_pending
    // route handler — no parallel implementation of the participant-insert.
    const existingConvo = {
      id: 'c1',
      status: 'PENDING',
      initiatorProfileId: 'p1', // p1 sent the PENDING; p2 is the missing participant
      profileAId: 'p1',
      profileBId: 'p2',
    }
    mockPrisma.conversation.findFirst.mockResolvedValue(existingConvo)
    // PENDING → INITIATED (promoteConversation)
    // INITIATED → ACCEPTED (acceptConversationOnReply)
    mockPrisma.conversation.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 1 })
    mockPrisma.conversation.findUniqueOrThrow.mockResolvedValue({
      ...existingConvo,
      status: 'ACCEPTED',
    })

    const result = await service.acceptConversationOnMatch('p1', 'p2')

    expect(mockPrisma.conversation.updateMany).toHaveBeenNthCalledWith(1, {
      where: { id: 'c1', status: 'PENDING' },
      data: { status: 'INITIATED', updatedAt: expect.any(Date) },
    })
    expect(mockPrisma.conversation.updateMany).toHaveBeenNthCalledWith(2, {
      where: { id: 'c1', status: 'INITIATED' },
      data: { status: 'ACCEPTED', updatedAt: expect.any(Date) },
    })
    expect(mockPrisma.conversationParticipant.createMany).toHaveBeenCalledWith({
      data: [{ conversationId: 'c1', profileId: 'p2' }],
      skipDuplicates: true,
    })
    expect(result.status).toBe('ACCEPTED')
  })

  it.each(['BLOCKED', 'ARCHIVED'] as const)(
    'does NOT promote %s conversations on mutual match',
    async (status) => {
      // Recipient-choice statuses (BLOCKED, ARCHIVED) must not be overridden by
      // a mutual like — the recipient's explicit decision outranks engagement
      // signals. DISCARDED is filtered upstream by activeConversationWhere.
      const existingConvo = {
        id: 'c1',
        status,
        initiatorProfileId: 'p1',
        profileAId: 'p1',
        profileBId: 'p2',
      }
      mockPrisma.conversation.findFirst.mockResolvedValue(existingConvo)

      const result = await service.acceptConversationOnMatch('p1', 'p2')

      expect(mockPrisma.conversation.updateMany).not.toHaveBeenCalled()
      expect(mockPrisma.conversationParticipant.createMany).not.toHaveBeenCalled()
      expect(result).toBe(existingConvo)
    }
  )

  it('sorts profile IDs consistently', async () => {
    mockPrisma.conversation.findFirst.mockResolvedValue(null)

    await service.acceptConversationOnMatch('p2', 'p1')

    expect(mockPrisma.conversation.findFirst).toHaveBeenCalledWith({
      where: {
        profileAId: 'p1',
        profileBId: 'p2',
        status: { not: 'DISCARDED' },
      },
    })
  })
})

describe('MessageService.resolveConversation', () => {
  it('refuses a conversation with yourself before touching the database', async () => {
    const tx: any = { conversation: { findFirst: vi.fn(), create: vi.fn() } }

    await expect(service.resolveConversation(tx, 'alice', 'alice')).rejects.toMatchObject({
      code: 'SELF_CONVERSATION',
    })
    expect(tx.conversation.findFirst).not.toHaveBeenCalled()
  })

  const existing = {
    id: 'c-existing',
    status: 'ACCEPTED',
    initiatorProfileId: 'alice',
    profileAId: 'alice',
    profileBId: 'bob',
  }

  it('returns wasCreated: false for an existing pair (either argument order)', async () => {
    const tx: any = {
      conversation: {
        findFirst: vi.fn().mockResolvedValue(existing),
        create: vi.fn(),
      },
      likedProfile: { count: vi.fn() },
    }

    const r1 = await service.resolveConversation(tx, 'alice', 'bob')
    const r2 = await service.resolveConversation(tx, 'bob', 'alice')

    expect(r1).toEqual({ convo: existing, wasCreated: false })
    expect(r2).toEqual({ convo: existing, wasCreated: false })
    expect(tx.conversation.create).not.toHaveBeenCalled()
    expect(tx.conversation.findFirst).toHaveBeenCalledTimes(2)
    // Both orderings resolve to the canonical sorted pair:
    for (const call of tx.conversation.findFirst.mock.calls) {
      expect(call[0].where).toEqual({
        profileAId: 'alice',
        profileBId: 'bob',
        status: { not: 'DISCARDED' },
      })
    }
  })

  it('creates INITIATED convo for fresh pair without mutual like', async () => {
    const created = {
      id: 'c-new',
      status: 'INITIATED',
      initiatorProfileId: 'alice',
      profileAId: 'alice',
      profileBId: 'bob',
    }
    const tx: any = {
      conversation: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(created),
      },
      likedProfile: { count: vi.fn().mockResolvedValue(0) },
    }

    const result = await service.resolveConversation(tx, 'alice', 'bob')

    expect(result).toEqual({ convo: created, wasCreated: true })
    expect(tx.conversation.create).toHaveBeenCalledTimes(1)
    const createArgs = tx.conversation.create.mock.calls[0][0]
    expect(createArgs.data.status).toBe('INITIATED')
    expect(createArgs.data.initiatorProfileId).toBe('alice')
    expect(createArgs.data.profileAId).toBe('alice')
    expect(createArgs.data.profileBId).toBe('bob')
  })

  it('creates ACCEPTED convo for fresh pair with mutual like', async () => {
    const created = {
      id: 'c-match',
      status: 'ACCEPTED',
      initiatorProfileId: 'alice',
      profileAId: 'alice',
      profileBId: 'bob',
    }
    const tx: any = {
      conversation: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue(created),
      },
      likedProfile: { count: vi.fn().mockResolvedValue(2) },
    }

    const result = await service.resolveConversation(tx, 'alice', 'bob')

    expect(result).toEqual({ convo: created, wasCreated: true })
    expect(tx.conversation.create.mock.calls[0][0].data.status).toBe('ACCEPTED')
  })

  it('handles P2002 by re-querying and returning existing row with wasCreated: false', async () => {
    const existing = {
      id: 'c-race-winner',
      status: 'INITIATED',
      initiatorProfileId: 'bob',
      profileAId: 'alice',
      profileBId: 'bob',
    }
    const p2002: any = new Error('Unique constraint failed')
    p2002.code = 'P2002'

    const findFirst = vi
      .fn()
      // first call: no existing
      .mockResolvedValueOnce(null)
      // re-query after P2002: existing
      .mockResolvedValueOnce(existing)

    const tx: any = {
      conversation: {
        findFirst,
        create: vi.fn().mockRejectedValue(p2002),
      },
      likedProfile: { count: vi.fn().mockResolvedValue(0) },
    }

    const result = await service.resolveConversation(tx, 'alice', 'bob')

    expect(result).toEqual({ convo: existing, wasCreated: false })
    expect(findFirst).toHaveBeenCalledTimes(2)
  })

  it('rethrows non-P2002 errors from conversation.create', async () => {
    const boom = new Error('something else')
    const tx: any = {
      conversation: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockRejectedValue(boom),
      },
      likedProfile: { count: vi.fn().mockResolvedValue(0) },
    }

    await expect(service.resolveConversation(tx, 'alice', 'bob')).rejects.toBe(boom)
  })
})

describe('MessageService.resolveConversation and the match queue', () => {
  beforeEach(() => vi.clearAllMocks())

  const makeTx = (existing: object | null) => ({
    conversation: {
      findFirst: vi.fn().mockResolvedValue(existing),
      create: vi.fn().mockResolvedValue({ id: 'c-new' }),
    },
    likedProfile: { count: vi.fn().mockResolvedValue(0) },
  })

  it.each([false, true])(
    'closes both entries for a new conversation, locking before the insert (pending: %s)',
    async (createAsPending) => {
      const tx = makeTx(null)

      await service.resolveConversation(tx, 'bob', 'alice', { createAsPending })

      expect(matchQueue.lockMatchQueue).toHaveBeenCalledExactlyOnceWith(tx)
      expect(matchQueue.lockMatchQueue).toHaveBeenCalledBefore(tx.conversation.create)
      expect(matchQueue.closePair).toHaveBeenCalledExactlyOnceWith(tx, 'alice', 'bob')
    }
  )

  it('neither locks nor changes the queue for an existing conversation', async () => {
    await service.resolveConversation(makeTx({ id: 'c-existing' }), 'alice', 'bob')

    expect(matchQueue.lockMatchQueue).not.toHaveBeenCalled()
    expect(matchQueue.closePair).not.toHaveBeenCalled()
  })
})

describe('MessageService.promoteConversation', () => {
  it('updates status to INITIATED via guarded updateMany and adds participant idempotently', async () => {
    const updateMany = vi.fn().mockResolvedValue({ count: 1 })
    const createMany = vi.fn().mockResolvedValue({ count: 1 })
    const tx: any = {
      conversation: { updateMany },
      conversationParticipant: { createMany },
    }
    await expect(service.promoteConversation(tx, 'c1', 'bob')).resolves.toBe(true)

    // Status update is guarded by `status: 'PENDING'` so a concurrently DISCARDED
    // or BLOCKED row cannot be revived.
    expect(updateMany).toHaveBeenCalledWith({
      where: { id: 'c1', status: 'PENDING' },
      data: { status: 'INITIATED', updatedAt: expect.any(Date) },
    })
    // Participant insertion is idempotent.
    expect(createMany).toHaveBeenCalledWith({
      data: [{ conversationId: 'c1', profileId: 'bob' }],
      skipDuplicates: true,
    })
  })

  it('is a silent no-op returning false when count===0 (peer-promoted, DISCARDED, BLOCKED, or absent)', async () => {
    // The status filter on PENDING absorbs every concurrent transition without
    // a probe: peer-promoter, recipient → BLOCKED, an admin/moderation DISCARD,
    // or a row that no longer exists all collapse to count===0 → return without
    // inserting the participant (the prior promoter inserted it, or the row
    // shouldn't be revived).
    const updateMany = vi.fn().mockResolvedValue({ count: 0 })
    const findUnique = vi.fn()
    const createMany = vi.fn()
    const tx: any = {
      conversation: { updateMany, findUnique },
      conversationParticipant: { createMany },
    }

    await expect(service.promoteConversation(tx, 'c1', 'bob')).resolves.toBe(false)
    expect(findUnique).not.toHaveBeenCalled()
    expect(createMany).not.toHaveBeenCalled()
  })
})

describe('MessageService.resolveConversation DISCARDED handling', () => {
  it('filters out DISCARDED conversations on lookup', async () => {
    const findFirst = vi.fn().mockResolvedValue(null)
    const create = vi.fn().mockResolvedValue({ id: 'c-new' })
    const tx: any = {
      conversation: { findFirst, create },
      likedProfile: { count: vi.fn().mockResolvedValue(0) },
    }
    await service.resolveConversation(tx, 'alice', 'bob')
    expect(findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { not: 'DISCARDED' },
        }),
      })
    )
  })

  it('creates PENDING with sender-only participants when createAsPending=true', async () => {
    const findFirst = vi.fn().mockResolvedValue(null)
    const create = vi.fn().mockResolvedValue({ id: 'c-new' })
    const tx: any = {
      conversation: { findFirst, create },
      likedProfile: { count: vi.fn().mockResolvedValue(0) },
    }
    await service.resolveConversation(tx, 'alice', 'bob', { createAsPending: true })
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'PENDING',
          participants: { create: [{ profileId: 'alice' }] },
        }),
      })
    )
  })

  it('createAsPending=true with a mutual match: bypass quarantine to INITIATED with both participants', async () => {
    // Mutual-match quarantine bypass: the recipient's prior like is opt-in to
    // contact, so the message is delivered as INITIATED instead of being held
    // PENDING. ACCEPTED would skip the recipient's reply requirement, so we
    // stop short of that.
    const likedProfileCount = vi.fn().mockResolvedValue(2) // both directions present
    const create = vi.fn().mockResolvedValue({ id: 'c-new' })
    const tx: any = {
      conversation: { findFirst: vi.fn().mockResolvedValue(null), create },
      likedProfile: { count: likedProfileCount },
    }
    await service.resolveConversation(tx, 'alice', 'bob', { createAsPending: true })

    expect(likedProfileCount).toHaveBeenCalled()
    expect(create.mock.calls[0][0].data.status).toBe('INITIATED')
    expect(create.mock.calls[0][0].data.participants).toEqual({
      create: [{ profileId: 'alice' }, { profileId: 'bob' }],
    })
  })
})

// acceptConversationOnReply is a thin mechanism: it trusts the caller
// (the route, via computeSendOutcome) to have already validated that the
// accept is legal. The service just writes the state transition.
describe('MessageService.acceptConversationOnReply', () => {
  it('transitions INITIATED → ACCEPTED via guarded updateMany', async () => {
    const tx: any = {
      conversation: {
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    }

    await service.acceptConversationOnReply(tx, 'c1')

    const args = tx.conversation.updateMany.mock.calls[0][0]
    expect(args.where).toEqual({ id: 'c1', status: 'INITIATED' })
    expect(args.data.status).toBe('ACCEPTED')
    expect(args.data.updatedAt).toBeInstanceOf(Date)
  })

  it('is a silent no-op when no INITIATED row matched (concurrent transition)', async () => {
    const tx: any = {
      conversation: {
        updateMany: vi.fn().mockResolvedValue({ count: 0 }),
      },
    }

    await expect(service.acceptConversationOnReply(tx, 'c1')).resolves.toBeUndefined()
    expect(tx.conversation.updateMany).toHaveBeenCalledTimes(1)
  })
})

// sendMessage is a thin mechanism: it trusts the caller (route, via
// computeSendOutcome) that the convo exists and the sender is allowed.
// It owns only input validation (empty content) and dedup.
describe('MessageService.sendMessage (new primitive)', () => {
  const builtMsg = {
    id: 'm-new',
    conversationId: 'c1',
    senderId: 'bob',
    content: 'hi',
    messageType: 'text/plain',
    createdAt: new Date(),
    sender: { id: 'bob', publicName: 'Bob', profileImages: [] },
    attachment: null,
  }

  function txForSend(opts: { duplicate?: any; created?: any } = {}): any {
    return {
      message: {
        findFirst: vi.fn().mockResolvedValue(opts.duplicate ?? null),
        create: vi.fn().mockResolvedValue(opts.created ?? builtMsg),
      },
      conversation: {
        update: vi.fn().mockResolvedValue(undefined),
      },
      conversationParticipant: { updateMany: vi.fn() },
    }
  }

  it('unarchives the conversation for the sender only', async () => {
    const tx = txForSend({})
    await service.sendMessage(tx, 'c1', 'bob', 'hi', 'text/plain')
    expect(tx.conversationParticipant.updateMany).toHaveBeenCalledWith({
      where: { conversationId: 'c1', profileId: 'bob', isArchived: true },
      data: { isArchived: false },
    })
  })

  it('does not unarchive on a duplicate send', async () => {
    const tx = txForSend({ duplicate: builtMsg })
    await service.sendMessage(tx, 'c1', 'bob', 'hi', 'text/plain')
    expect(tx.conversationParticipant.updateMany).not.toHaveBeenCalled()
  })

  it('writes a message and returns isDuplicate: false', async () => {
    const tx = txForSend({})
    const result = await service.sendMessage(tx, 'c1', 'bob', 'hi', 'text/plain')
    expect(result.isDuplicate).toBe(false)
    expect(result.message.id).toBe('m-new')
    expect(tx.message.create).toHaveBeenCalledTimes(1)
  })

  it('returns isDuplicate: true for identical text within 5s, no new row', async () => {
    const tx = txForSend({ duplicate: builtMsg })
    const result = await service.sendMessage(tx, 'c1', 'bob', 'hi', 'text/plain')
    expect(result.isDuplicate).toBe(true)
    expect(tx.message.create).not.toHaveBeenCalled()
    // Do not bump the parent conversation on a duplicate send — inbox
    // ordering should only advance for real new activity.
    expect(tx.conversation.update).not.toHaveBeenCalled()
  })

  it('bumps parent conversation.updatedAt on non-duplicate send (inbox ordering)', async () => {
    const tx = txForSend({})
    await service.sendMessage(tx, 'c1', 'bob', 'hi', 'text/plain')
    expect(tx.conversation.update).toHaveBeenCalledTimes(1)
    const args = tx.conversation.update.mock.calls[0][0]
    expect(args.where).toEqual({ id: 'c1' })
    expect(args.data.updatedAt).toBeInstanceOf(Date)
  })

  it('skips dedup for attachment-bearing (voice) messages', async () => {
    const tx = txForSend({})
    await service.sendMessage(tx, 'c1', 'bob', '', 'audio/voice', {
      filePath: 'voice/x.opus',
      mimeType: 'audio/ogg',
      fileSize: 1000,
      duration: 5,
    })
    expect(tx.message.findFirst).not.toHaveBeenCalled()
    expect(tx.message.create).toHaveBeenCalledTimes(1)
  })

  it('throws MessagingError(EMPTY_MESSAGE) on empty text content', async () => {
    const tx = txForSend({})
    await expect(service.sendMessage(tx, 'c1', 'bob', '   ', 'text/plain')).rejects.toMatchObject({
      name: 'MessagingError',
      code: 'EMPTY_MESSAGE',
    })
    expect(tx.message.create).not.toHaveBeenCalled()
  })
})

describe('MessageService.sendWelcomeMessage', () => {
  it('reads the template for the recipient locale and sends its content verbatim', async () => {
    mockPrisma.messageTemplate.findUnique.mockResolvedValueOnce({
      id: 't1',
      type: 'welcome',
      locale: 'hu',
      content: 'Üdv az oldalon',
    })
    mockPrisma.conversation.findFirst.mockResolvedValue(null)
    mockPrisma.conversation.create.mockResolvedValue({
      id: 'c1',
      status: 'INITIATED',
      profileAId: 'sys-sender',
      profileBId: 'p2',
      initiatorProfileId: 'sys-sender',
    })
    mockPrisma.message.findFirst.mockResolvedValue(null)
    mockPrisma.message.create.mockResolvedValue({ id: 'm1' })
    mockPrisma.conversation.update.mockResolvedValue({})

    await service.sendWelcomeMessage('p2', 'hu')

    expect(mockPrisma.messageTemplate.findUnique).toHaveBeenCalledWith({
      where: { type_locale: { type: 'welcome', locale: 'hu' } },
    })
    const createArgs = mockPrisma.message.create.mock.calls[0][0]
    expect(createArgs.data.content).toBe('Üdv az oldalon')
  })

  it('does not send when the requested locale has no template (no fallback to other languages)', async () => {
    mockPrisma.messageTemplate.findUnique.mockResolvedValue(null)

    await service.sendWelcomeMessage('p2', 'fr')

    expect(mockPrisma.messageTemplate.findUnique).toHaveBeenCalledTimes(1)
    expect(mockPrisma.messageTemplate.findUnique).toHaveBeenCalledWith({
      where: { type_locale: { type: 'welcome', locale: 'fr' } },
    })
    expect(mockPrisma.message.create).not.toHaveBeenCalled()
    expect(mockPrisma.conversation.create).not.toHaveBeenCalled()
  })
})

describe('MessageService.editMessage', () => {
  const conversation = { status: 'ACCEPTED', profileAId: 'p1', profileBId: 'p2' }
  const editableTarget = {
    conversationId: 'c1',
    messageType: 'text/plain',
    attachment: null,
    _count: { images: 0 },
    conversation,
  }
  let tx: any

  beforeEach(() => {
    tx = mockPrisma
    tx.$queryRaw = vi.fn().mockResolvedValue([])
  })

  it('updates content and editedAt of the latest own text message', async () => {
    tx.message.findFirst.mockResolvedValueOnce(editableTarget).mockResolvedValueOnce({ id: 'm1' })
    tx.message.update.mockResolvedValue({ id: 'm1', content: 'fixed' })

    const res = await service.editMessage(tx, 'm1', 'p1', '  fixed  ')

    expect(res).toEqual({ message: { id: 'm1', content: 'fixed' }, conversation })
    const updateArgs = tx.message.update.mock.calls[0][0]
    expect(updateArgs.where).toEqual({ id: 'm1' })
    expect(updateArgs.data.content).toBe('fixed')
    expect(updateArgs.data.editedAt).toBeInstanceOf(Date)
    // Edits are not activity: the conversation's updatedAt must stay put.
    expect(tx.conversation.update).not.toHaveBeenCalled()
  })

  it('only looks up messages sent by the editor in a conversation visible to them', async () => {
    tx.message.findFirst.mockResolvedValueOnce(null)

    await expect(service.editMessage(tx, 'm1', 'p1', 'x')).rejects.toMatchObject({
      code: 'MESSAGE_NOT_FOUND',
    })
    const where = tx.message.findFirst.mock.calls[0][0].where
    expect(where.id).toBe('m1')
    expect(where.senderId).toBe('p1')
    expect(where.conversation.OR).toBeDefined()
    expect(tx.message.update).not.toHaveBeenCalled()
  })

  it('locks the conversation before checking for later messages', async () => {
    tx.message.findFirst.mockResolvedValueOnce(editableTarget).mockResolvedValueOnce({ id: 'm1' })
    tx.message.update.mockResolvedValue({ id: 'm1' })

    await service.editMessage(tx, 'm1', 'p1', 'x')

    expect(tx.$queryRaw).toHaveBeenCalledTimes(1)
    expect(tx.$queryRaw.mock.calls[0][0].join('?')).toMatch(/FOR UPDATE/)
    expect(tx.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(
      tx.message.findFirst.mock.invocationCallOrder[1]
    )
  })

  it('rejects when a later message exists in the conversation', async () => {
    tx.message.findFirst
      .mockResolvedValueOnce(editableTarget)
      .mockResolvedValueOnce({ id: 'reply' })

    await expect(service.editMessage(tx, 'm1', 'p1', 'x')).rejects.toMatchObject({
      code: 'MESSAGE_NOT_EDITABLE',
    })
    expect(tx.message.update).not.toHaveBeenCalled()
  })

  it.each([
    ['voice', { messageType: 'audio/voice', attachment: { id: 'a1' } }],
    ['image', { _count: { images: 1 } }],
  ])('rejects %s messages', async (_label, override) => {
    tx.message.findFirst.mockResolvedValueOnce({ ...editableTarget, ...override })

    await expect(service.editMessage(tx, 'm1', 'p1', 'x')).rejects.toMatchObject({
      code: 'MESSAGE_NOT_EDITABLE',
    })
    expect(tx.message.update).not.toHaveBeenCalled()
  })

  it('rejects whitespace-only content', async () => {
    tx.message.findFirst.mockResolvedValueOnce(editableTarget)

    await expect(service.editMessage(tx, 'm1', 'p1', '   ')).rejects.toMatchObject({
      code: 'EMPTY_MESSAGE',
    })
    expect(tx.message.update).not.toHaveBeenCalled()
  })
})
