import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createMockPrisma } from '../../test-utils/prisma'

let mockPrisma: any = {}
vi.mock('../../lib/prisma', () => ({
  get prisma() {
    return mockPrisma
  },
}))

let service: any

beforeEach(async () => {
  Object.assign(mockPrisma, createMockPrisma())
  mockPrisma.userContent.findMany = vi.fn().mockResolvedValue([])
  const { UserContentService } = await import('../../services/userContent.service')
  service = UserContentService.getInstance()
})

const box = { south: 40, north: 50, west: 10, east: 20 }

describe('findInBounds', () => {
  it('constrains the query to the requested kinds', async () => {
    await service.findInBounds(box, { kinds: ['post', 'event'] })

    const { where } = mockPrisma.userContent.findMany.mock.calls[0][0]
    expect(where.kind).toEqual({ in: ['post', 'event'] })
  })

  it('keeps the bounds and visibility filters alongside the kind filter', async () => {
    await service.findInBounds(box, { kinds: ['community'] })

    const { where } = mockPrisma.userContent.findMany.mock.calls[0][0]
    expect(where).toMatchObject({
      isDeleted: false,
      isVisible: true,
      lat: { gte: 40, lte: 50 },
      lon: { gte: 10, lte: 20 },
    })
  })
})

describe('findByProfileId', () => {
  it('returns only visible, non-deleted content of the profile', async () => {
    await service.findByProfileId('p1', { limit: 20, offset: 0 })

    const { where } = mockPrisma.userContent.findMany.mock.calls[0][0]
    expect(where).toMatchObject({ postedById: 'p1', isDeleted: false, isVisible: true })
  })
})

describe('findAllWithLocation', () => {
  it('excludes content whose author account is blocked', async () => {
    await service.findAllWithLocation('viewer-1', ['post'])

    const { where } = mockPrisma.userContent.findMany.mock.calls[0][0]
    expect(where.postedBy.user).toEqual({ isBlocked: false })
  })
})

describe('feeds hide content by blocked authors', () => {
  it('findFeed', async () => {
    await service.findFeed({ kind: 'post', limit: 10, offset: 0 })
    const { where } = mockPrisma.userContent.findMany.mock.calls[0][0]
    expect(where.postedBy).toEqual({ user: { isBlocked: false } })
  })

  it('findInBounds', async () => {
    await service.findInBounds(box, { kinds: ['post'] })
    const { where } = mockPrisma.userContent.findMany.mock.calls[0][0]
    expect(where.postedBy).toEqual({ user: { isBlocked: false } })
  })

  it('findNearby', async () => {
    await service.findNearby(47.5, 19.0, 10, { kind: 'post', limit: 10, offset: 0 })
    const { where } = mockPrisma.userContent.findMany.mock.calls[0][0]
    expect(where.postedBy).toEqual({ user: { isBlocked: false } })
  })
})

describe('map reads hide past events', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-11-20T12:00:00Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const expected = {
    OR: [
      { kind: { not: 'event' } },
      { event: { startsAt: { gte: new Date('2026-11-20T12:00:00Z') } } },
    ],
  }

  it('findAllWithLocation', async () => {
    await service.findAllWithLocation('viewer-1', ['event'])
    const { where } = mockPrisma.userContent.findMany.mock.calls[0][0]
    expect(where).toMatchObject(expected)
  })

  it('findInBounds', async () => {
    await service.findInBounds(box, { kinds: ['event'] })
    const { where } = mockPrisma.userContent.findMany.mock.calls[0][0]
    expect(where).toMatchObject(expected)
  })
})

describe('listForModeration', () => {
  const list = async (query: Record<string, unknown> = {}) => {
    mockPrisma.userContent.count.mockResolvedValue(50)
    const result = await service.listForModeration({
      status: 'all',
      pageSize: 24,
      ...query,
    })
    return { result, args: mockPrisma.userContent.findMany.mock.calls[0][0] }
  }

  it('lists everything not deleted, including content its author has hidden', async () => {
    const { args } = await list()
    expect(args.where).toEqual({ isDeleted: false })
  })

  it.each([
    ['active', false],
    ['blocked', true],
  ])('status %s', async (status, isModerated) => {
    const { args } = await list({ status, kind: 'event' })
    expect(args.where).toEqual({ isDeleted: false, isModerated, kind: 'event' })
  })

  const row = (id: string) => ({ id, createdAt: new Date('2026-12-01T10:00:00.123Z') })

  it('returns a cursor to the last row when there are more', async () => {
    mockPrisma.userContent.findMany.mockResolvedValue([row('a'), row('b'), row('c')])

    const { args, result } = await list({ pageSize: 2 })

    expect(args).toMatchObject({ take: 3, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }] })
    expect(result).toEqual({
      rows: [row('a'), row('b')],
      total: 50,
      nextCursor: '2026-12-01T10:00:00.123Z_b',
    })
  })

  it('returns no cursor on the last page', async () => {
    mockPrisma.userContent.findMany.mockResolvedValue([row('a'), row('b')])
    expect((await list({ pageSize: 2 })).result.nextCursor).toBeNull()
  })

  it('continues after the cursor row, but counts the whole set', async () => {
    const { createdAt } = row('b')
    const { args } = await list({ status: 'blocked', cursor: { createdAt, id: 'b' } })

    expect(args.where).toEqual({
      isDeleted: false,
      isModerated: true,
      OR: [{ createdAt: { lt: createdAt } }, { createdAt, id: { gt: 'b' } }],
    })
    expect(args).not.toHaveProperty('skip')
    expect(mockPrisma.userContent.count).toHaveBeenCalledWith({
      where: { isDeleted: false, isModerated: true },
    })
  })

  it('loads the text that events and communities keep in their own tables', async () => {
    const { args } = await list()
    expect(args.include).toMatchObject({
      event: { select: { venue: true } },
      community: { select: { description: true, contactUrl: true, contactEmail: true } },
    })
  })
})

describe('existsNotDeleted', () => {
  it('looks for the id among content that is not deleted', async () => {
    mockPrisma.userContent.findFirst.mockResolvedValueOnce({ id: 'c1' }).mockResolvedValueOnce(null)

    expect(await service.existsNotDeleted('c1')).toBe(true)
    expect(await service.existsNotDeleted('c1')).toBe(false)
    expect(mockPrisma.userContent.findFirst.mock.calls[0][0].where).toEqual({
      id: 'c1',
      isDeleted: false,
    })
  })
})
