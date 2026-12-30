import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createMockPrisma } from '../../test-utils/prisma'

let mockPrisma: any = {}
vi.mock('../../lib/prisma', () => ({
  get prisma() {
    return mockPrisma
  },
}))

let mockAttachMany: any
vi.mock('../../services/image.service', () => ({
  ImageService: {
    getInstance: () => ({ attachManyToUserContentTx: mockAttachMany }),
  },
  ImageServiceError: class extends Error {
    constructor(
      public code: string,
      message: string
    ) {
      super(message)
    }
  },
}))

let service: any

beforeEach(async () => {
  Object.assign(mockPrisma, createMockPrisma())
  mockPrisma.userContent.create = vi.fn().mockResolvedValue({
    id: 'content-1',
    kind: 'event',
    content: 'hello world hello world',
    postedById: 'profile-1',
    event: { startsAt: new Date('2030-01-01T10:00:00Z'), venue: null },
    postedBy: { id: 'profile-1', profileImages: [] },
  })
  mockPrisma.$transaction = vi.fn((fn: any) => fn(mockPrisma))
  mockPrisma.eventAttendance.create = vi.fn().mockResolvedValue({})
  mockAttachMany = vi.fn().mockResolvedValue(undefined)
  const mod = await import('../../services/event.service')
  ;(mod.EventService as any).eventInstance = undefined
  service = mod.EventService.getInstance()
})

describe('EventService.create with imageIds', () => {
  const baseData = {
    content: 'x'.repeat(20),
    startsAt: new Date('2030-01-01T10:00:00Z'),
  }

  it('calls attachManyToUserContentTx with imageIds + new contentId', async () => {
    await service.create('profile-1', { ...baseData, imageIds: ['img-a'] })
    expect(mockAttachMany).toHaveBeenCalledWith(mockPrisma, ['img-a'], 'content-1', 'profile-1')
  })

  it('does not call attach for omitted imageIds', async () => {
    await service.create('profile-1', baseData)
    expect(mockAttachMany).not.toHaveBeenCalled()
  })

  it('does not call attach for empty imageIds', async () => {
    await service.create('profile-1', { ...baseData, imageIds: [] })
    expect(mockAttachMany).not.toHaveBeenCalled()
  })
})

describe('EventService.create — creator auto-RSVP', () => {
  it('inserts an EventAttendance(GOING) for the poster inside the same transaction', async () => {
    mockPrisma.eventAttendance.create = vi.fn().mockResolvedValue({
      eventContentId: 'content-1',
      profileId: 'profile-1',
      status: 'GOING',
    })

    await service.create('profile-1', {
      content: 'hello world hello world',
      startsAt: new Date('2030-01-01T10:00:00Z'),
      venue: null,
    })

    expect(mockPrisma.eventAttendance.create).toHaveBeenCalledTimes(1)
    expect(mockPrisma.eventAttendance.create).toHaveBeenCalledWith({
      data: {
        eventContentId: 'content-1',
        profileId: 'profile-1',
        status: 'GOING',
      },
    })
  })
})

// Tag semantics are covered in post.service.spec.ts — the helpers live on the
// shared UserContentService base. These assert EventService is wired to them.
describe('EventService tag wiring', () => {
  beforeEach(() => {
    mockPrisma.tag.findMany = vi.fn().mockResolvedValue([{ id: 'tag-a' }])
  })

  it('connects tags on create', async () => {
    await service.create('profile-1', {
      content: 'x'.repeat(20),
      startsAt: new Date('2030-01-01T10:00:00Z'),
      tagIds: ['tag-a'],
    })

    const createArg = mockPrisma.userContent.create.mock.calls[0][0]
    expect(createArg.data.tags).toEqual({ connect: [{ id: 'tag-a' }] })
  })

  it('replaces tags on update without leaking tagIds into the scalar update', async () => {
    mockPrisma.userContent.updateMany = vi.fn().mockResolvedValue({ count: 1 })
    mockPrisma.userContent.update = vi.fn().mockResolvedValue({})
    mockPrisma.userContent.findFirst = vi.fn().mockResolvedValue({ id: 'content-1' })

    await service.update('content-1', 'profile-1', {
      startsAt: new Date('2030-02-01T10:00:00Z'),
      tagIds: ['tag-a'],
    })

    expect(mockPrisma.userContent.update).toHaveBeenCalledWith({
      where: { id: 'content-1' },
      data: { tags: { set: [{ id: 'tag-a' }] } },
    })
    expect(mockPrisma.userContent.updateMany.mock.calls[0][0].data).not.toHaveProperty('tagIds')
  })
})

describe('EventService external imports', () => {
  const baseData = {
    content: 'x'.repeat(20),
    startsAt: new Date('2030-01-01T10:00:00Z'),
  }

  it('stores the external ref on create', async () => {
    await service.create('profile-1', baseData, {
      source: 'parasztsuli',
      id: '97',
      url: 'https://parasztsuli.hu/hu/events/x/',
    })

    const createArg = mockPrisma.userContent.create.mock.calls[0][0]
    expect(createArg.data).toMatchObject({ externalSource: 'parasztsuli', externalId: '97' })
    expect(createArg.data.event.create.externalUrl).toBe('https://parasztsuli.hu/hu/events/x/')
  })

  it('stores null external ref for member-created events', async () => {
    await service.create('profile-1', baseData)

    const createArg = mockPrisma.userContent.create.mock.calls[0][0]
    expect(createArg.data).toMatchObject({ externalSource: null, externalId: null })
    expect(createArg.data.event.create.externalUrl).toBeNull()
  })

  it('lists all events of a source, including poster-deleted ones, as flat rows', async () => {
    const startsAt = new Date('2030-01-01T10:00:00Z')
    mockPrisma.userContent.findMany = vi.fn().mockResolvedValue([
      { id: 'content-1', externalId: '97', isDeleted: false, event: { startsAt } },
      { id: 'content-2', externalId: '98', isDeleted: true, event: { startsAt } },
    ])

    const rows = await service.findByExternalSource('parasztsuli')

    expect(mockPrisma.userContent.findMany.mock.calls[0][0].where).toEqual({
      kind: 'event',
      externalSource: 'parasztsuli',
    })
    expect(rows).toEqual([
      { id: 'content-1', externalId: '97', startsAt, isDeleted: false },
      { id: 'content-2', externalId: '98', startsAt, isDeleted: true },
    ])
  })

  it('adminSoftDelete ignores the poster and releases the external ref', async () => {
    mockPrisma.userContent.updateMany = vi.fn().mockResolvedValue({ count: 1 })

    await expect(service.adminSoftDelete('content-1')).resolves.toEqual({ id: 'content-1' })
    expect(mockPrisma.userContent.updateMany).toHaveBeenCalledWith({
      where: { id: 'content-1', kind: 'event', isDeleted: false },
      data: { isDeleted: true, externalSource: null, externalId: null },
    })
  })

  it('adminSoftDelete returns null when nothing matched', async () => {
    mockPrisma.userContent.updateMany = vi.fn().mockResolvedValue({ count: 0 })

    await expect(service.adminSoftDelete('content-1')).resolves.toBeNull()
  })
})

describe('EventService.findManyByIdsHydrated', () => {
  it('fetches the ids with the same visibility rules as findByIdHydrated', async () => {
    mockPrisma.userContent.findMany = vi.fn().mockResolvedValue([{ id: 'c1' }])

    const rows = await service.findManyByIdsHydrated(['c1', 'c2'], 'viewer-1')

    expect(rows).toEqual([{ id: 'c1' }])
    const args = mockPrisma.userContent.findMany.mock.calls[0][0]
    expect(args.where).toEqual({
      id: { in: ['c1', 'c2'] },
      kind: 'event',
      isDeleted: false,
      OR: [{ postedById: 'viewer-1' }, { isDeleted: false, isVisible: true, isModerated: false }],
    })
    expect(args.include.tags).toBeDefined()
  })

  it('skips the query when there are no ids', async () => {
    mockPrisma.userContent.findMany = vi.fn()

    await expect(service.findManyByIdsHydrated([], 'viewer-1')).resolves.toEqual([])
    expect(mockPrisma.userContent.findMany).not.toHaveBeenCalled()
  })
})
