import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMockPrisma } from '../../test-utils/prisma'

const mockPrisma: any = {}
vi.mock('../../lib/prisma', () => ({
  get prisma() {
    return mockPrisma
  },
}))
vi.mock('../../services/image.service', () => ({ ImageService: { getInstance: () => ({}) } }))

import { UserContentService } from '../../services/userContent.service'
import { PostService } from '../../services/post.service'
import { EventNotVisibleError, EventService } from '../../services/event.service'
import { CommunityService } from '../../services/community.service'

const PUBLIC = { isDeleted: false, isVisible: true, isModerated: false }
const VIEWABLE = { isDeleted: false, OR: [{ postedById: 'viewer-1' }, PUBLIC] }

const content = UserContentService.getInstance()
const page = { limit: 20, offset: 0 }
const box = { south: 40, north: 50, west: 10, east: 20 }

beforeEach(() => {
  Object.assign(mockPrisma, createMockPrisma())
  mockPrisma.userContent.findMany.mockResolvedValue([])
  mockPrisma.userContent.findFirst.mockResolvedValue(null)
})

describe('public lists leave out moderated content without reading its flags', () => {
  it.each([
    ['findFeed', () => content.findFeed({ ...page, includeInvisible: false })],
    ['findInBounds', () => content.findInBounds(box, { kinds: ['post'] })],
    ['findNearby', () => content.findNearby(47, 19, 10, { ...page, includeInvisible: false })],
    ['findByProfileId', () => content.findByProfileId('p1', page)],
    ['findAllWithLocation', () => content.findAllWithLocation('viewer-1', ['post'])],
  ])('%s', async (_name, read) => {
    await read()

    const { where, include } = mockPrisma.userContent.findMany.mock.calls[0][0]
    expect(where).toMatchObject(PUBLIC)
    expect(include).not.toHaveProperty('moderationFlags')
  })
})

describe('the author keeps their moderated content', () => {
  it('findByProfileIdOwner', async () => {
    await content.findByProfileIdOwner('p1', page)

    const { where, include } = mockPrisma.userContent.findMany.mock.calls[0][0]
    expect(where).not.toHaveProperty('isModerated')
    // Only the active flag, and only what the author may read of it.
    expect(include.moderationFlags).toEqual({
      where: { clearedAt: null },
      select: { reason: true, flaggedAt: true },
    })
  })
})

describe('direct reads let only the author open moderated content', () => {
  it('findByIdMetadata', async () => {
    await content.findByIdMetadata('c1', 'viewer-1')

    const { where } = mockPrisma.userContent.findFirst.mock.calls[0][0]
    expect(where).toMatchObject({ id: 'c1', ...VIEWABLE })
  })

  it('rsvp refuses an event the viewer cannot open', async () => {
    const rsvp = EventService.getInstance().rsvp('viewer-1', 'c1', 'GOING')

    await expect(rsvp).rejects.toBeInstanceOf(EventNotVisibleError)
    const { where } = mockPrisma.userContent.findFirst.mock.calls[0][0]
    expect(where).toMatchObject({ id: 'c1', kind: 'event', ...VIEWABLE })
  })
})

describe.each([
  ['post', PostService.getInstance()],
  ['event', EventService.getInstance()],
  ['community', CommunityService.getInstance()],
])('%s service', (kind, service) => {
  it('findByIdHydrated', async () => {
    await service.findByIdHydrated('c1', 'viewer-1')

    const { where } = mockPrisma.userContent.findFirst.mock.calls[0][0]
    expect(where).toMatchObject({ id: 'c1', kind, ...VIEWABLE })
  })

  it('findManyByIdsHydrated', async () => {
    await service.findManyByIdsHydrated(['c1'], 'viewer-1')

    const { where } = mockPrisma.userContent.findMany.mock.calls[0][0]
    expect(where).toMatchObject({ kind, ...VIEWABLE })
  })

  it('findByProfileIdHydrated leaves moderated content out for other viewers', async () => {
    await service.findByProfileIdHydrated('p1', 'viewer-1', { ...page, includeInvisible: false })

    const { where } = mockPrisma.userContent.findMany.mock.calls[0][0]
    expect(where).toMatchObject({ postedById: 'p1', kind, ...PUBLIC })
  })

  it('findByProfileIdHydrated keeps it for the author', async () => {
    await service.findByProfileIdHydrated('p1', 'p1', { ...page, includeInvisible: true })

    const { where } = mockPrisma.userContent.findMany.mock.calls[0][0]
    expect(where).toEqual({ postedById: 'p1', kind, isDeleted: false })
  })
})

describe('the author cannot change moderated content', () => {
  const EDITABLE = { id: 'c1', postedById: 'p1', isDeleted: false, isModerated: false }

  beforeEach(() => {
    mockPrisma.userContent.updateMany.mockResolvedValue({ count: 0 })
    // The shared mock's $transaction closes over its own client.
    mockPrisma.$transaction = vi.fn((fn: (tx: unknown) => unknown) => fn(mockPrisma))
  })

  it.each([
    ['softDelete', () => content.softDelete('c1', 'p1')],
    ['setVisibility', () => content.setVisibility('c1', 'p1', true)],
    ['post update', () => PostService.getInstance().update('c1', 'p1', { isVisible: true })],
    ['event update', () => EventService.getInstance().update('c1', 'p1', { isVisible: true })],
    [
      'community update',
      () => CommunityService.getInstance().update('c1', 'p1', { isVisible: true }),
    ],
  ])('%s', async (_name, write) => {
    expect(await write()).toBeNull()

    const { where } = mockPrisma.userContent.updateMany.mock.calls[0][0]
    expect(where).toMatchObject(EDITABLE)
    expect(mockPrisma.userContent.update).not.toHaveBeenCalled()
    expect(mockPrisma.postContent.update).not.toHaveBeenCalled()
    expect(mockPrisma.eventContent.update).not.toHaveBeenCalled()
    expect(mockPrisma.communityContent.update).not.toHaveBeenCalled()
  })
})
