import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const mockGetList = vi.fn()
vi.mock('@/services/browseList.service', () => ({
  BrowseListService: { getInstance: () => ({ getList: mockGetList }) },
}))

vi.mock('@/services/cluster.service', () => ({
  ClusterService: { getInstance: () => ({}) },
}))

const mockGetProfilesPublicByIds = vi.fn()
vi.mock('@/services/profile.service', () => ({
  ProfileService: { getInstance: () => ({ getProfilesPublicByIds: mockGetProfilesPublicByIds }) },
}))

const mockFindPosts = vi.fn()
vi.mock('@/services/post.service', () => ({
  PostService: { getInstance: () => ({ findManyByIdsHydrated: mockFindPosts }) },
}))

const mockFindEvents = vi.fn()
vi.mock('@/services/event.service', () => ({
  EventService: { getInstance: () => ({ findManyByIdsHydrated: mockFindEvents }) },
}))

const mockFindCommunities = vi.fn()
vi.mock('@/services/community.service', () => ({
  CommunityService: { getInstance: () => ({ findManyByIdsHydrated: mockFindCommunities }) },
}))

vi.mock('@/lib/appconfig', () => ({ appConfig: {} }))

vi.mock('../../api/mappers/context', () => ({
  mapperContext: vi.fn(() => ({ lang: 'en' })),
}))

vi.mock('../../api/mappers/profile.mappers', () => ({
  mapProfileToPublic: vi.fn((p: any, dating: boolean, locale: string) => ({
    id: p.id,
    mapped: 'public-profile',
    dating,
    locale,
  })),
}))

vi.mock('../../api/mappers/post.mappers', () => ({
  mapDbPostToDetail: vi.fn((row: any) => ({ id: row.id, mapped: 'post-detail' })),
  mapDbPostToOwner: vi.fn((row: any) => ({ id: row.id, mapped: 'post-owner' })),
}))

vi.mock('../../api/mappers/event.mappers', () => ({
  mapDbEventToDetail: vi.fn((row: any) => ({ id: row.id, mapped: 'event-detail' })),
  mapDbEventToOwner: vi.fn((row: any) => ({ id: row.id, mapped: 'event-owner' })),
}))

vi.mock('../../api/mappers/community.mappers', () => ({
  mapDbCommunityToDetail: vi.fn((row: any) => ({ id: row.id, mapped: 'community-detail' })),
  mapDbCommunityToOwner: vi.fn((row: any) => ({ id: row.id, mapped: 'community-owner' })),
}))

vi.mock('../../api/mappers/tag.mappers', () => ({
  mapTagsTranslated: vi.fn(() => []),
}))

import findProfileRoutes from '../../api/routes/findProfile.route'
import { mapProfileToPublic } from '../../api/mappers/profile.mappers'
import { MockFastify, MockReply } from '../../test-utils/fastify'

let fastify: MockFastify
let reply: MockReply

const session = {
  profileId: 'viewer-1',
  lang: 'en',
  profile: { isSocialActive: true, isDatingActive: false },
}

const query = {
  south: '47.0',
  north: '48.0',
  west: '18.5',
  east: '19.5',
  kinds: 'profile,post,event,community',
  seed: 'visit-seed',
}

const call = (q: Record<string, string> = query, s: any = session) =>
  fastify.routes['GET /list']!({ session: s, query: q, log: { error: vi.fn() } }, reply)

beforeEach(async () => {
  for (const m of [
    mockGetProfilesPublicByIds,
    mockFindPosts,
    mockFindEvents,
    mockFindCommunities,
  ]) {
    m.mockResolvedValue([])
  }
  fastify = new MockFastify()
  reply = new MockReply()
  await findProfileRoutes(fastify as any, {})
})

afterEach(() => {
  vi.clearAllMocks()
})

describe('GET /list', () => {
  it('returns 403 when the viewer is not social-active', async () => {
    await call(query, { ...session, profile: { isSocialActive: false } })

    expect(reply.statusCode).toBe(403)
    expect(mockGetList).not.toHaveBeenCalled()
  })

  it('returns 400 when bounds or kinds are missing', async () => {
    await call({ south: '47.0', north: '48.0' })

    expect(reply.statusCode).toBe(400)
  })

  it('returns 400 when the limit is above the maximum', async () => {
    await call({ ...query, limit: '101' })

    expect(reply.statusCode).toBe(400)
  })

  it('shuffles afresh when the seed is missing', async () => {
    mockGetList.mockResolvedValue({ refs: [], total: 0 })
    const { seed: _seed, ...withoutSeed } = query

    await call(withoutSeed)
    await call(withoutSeed)

    expect(reply.statusCode).toBe(200)
    const [first, second] = mockGetList.mock.calls.map((c) => c[5])
    expect(first).toEqual(expect.any(String))
    expect(first).not.toBe('')
    expect(second).not.toBe(first)
  })

  it('returns 400 when the seed is empty', async () => {
    await call({ ...query, seed: '' })

    expect(reply.statusCode).toBe(400)
    expect(mockGetList).not.toHaveBeenCalled()
  })

  it('passes bbox, filters and default paging to the browse list service', async () => {
    mockGetList.mockResolvedValue({ refs: [], total: 0 })

    await call({ ...query, tagIds: 'cabcdef01' })

    expect(mockGetList).toHaveBeenCalledWith(
      'viewer-1',
      [18.5, 47.0, 19.5, 48.0],
      ['cabcdef01'],
      ['profile', 'post', 'event', 'community'],
      { limit: 24, offset: 0 },
      'visit-seed',
      undefined
    )
    expect(reply.payload).toEqual({ success: true, total: 0, hasMore: false, items: [] })
  })

  it('passes `since` to the browse list service as a date', async () => {
    mockGetList.mockResolvedValue({ refs: [], total: 0 })

    await call({ ...query, since: '2026-11-01T09:00:00.000Z' })

    expect(mockGetList.mock.calls[0]![6]).toEqual(new Date('2026-11-01T09:00:00.000Z'))
  })

  it('returns 400 when `since` is not an ISO datetime', async () => {
    await call({ ...query, since: 'last week' })

    expect(reply.statusCode).toBe(400)
    expect(mockGetList).not.toHaveBeenCalled()
  })

  it('hydrates each kind and keeps the ranked order of the refs', async () => {
    mockGetList.mockResolvedValue({
      refs: [
        { kind: 'event', id: 'e1', distanceKm: 0.5, highlighted: false },
        { kind: 'profile', id: 'p1', distanceKm: 1, highlighted: true },
        { kind: 'community', id: 'c1', distanceKm: 2, highlighted: false },
        { kind: 'post', id: 'po1', distanceKm: 3, highlighted: false },
      ],
      total: 4,
    })
    mockGetProfilesPublicByIds.mockResolvedValue([{ id: 'p1' }])
    mockFindPosts.mockResolvedValue([{ id: 'po1', postedById: 'other' }])
    mockFindEvents.mockResolvedValue([{ id: 'e1', postedById: 'other' }])
    mockFindCommunities.mockResolvedValue([{ id: 'c1', postedById: 'other' }])

    await call()

    expect(mockGetProfilesPublicByIds).toHaveBeenCalledWith(['p1'], 'viewer-1', {
      includeRestricted: true,
    })
    expect(mockFindPosts).toHaveBeenCalledWith(['po1'], 'viewer-1')
    expect(mockFindEvents).toHaveBeenCalledWith(['e1'], 'viewer-1')
    expect(mockFindCommunities).toHaveBeenCalledWith(['c1'], 'viewer-1')
    expect(reply.statusCode).toBe(200)
    expect(reply.payload.items).toEqual([
      { kind: 'event', distanceKm: 0.5, event: { id: 'e1', mapped: 'event-detail' } },
      {
        kind: 'profile',
        distanceKm: 1,
        highlighted: true,
        profile: { id: 'p1', mapped: 'public-profile', dating: false, locale: 'en' },
      },
      { kind: 'community', distanceKm: 2, community: { id: 'c1', mapped: 'community-detail' } },
      { kind: 'post', distanceKm: 3, post: { id: 'po1', mapped: 'post-detail' } },
    ])
  })

  it('grants restricted photos to potential matches only', async () => {
    mockGetList.mockResolvedValue({
      refs: [
        { kind: 'profile', id: 'match', distanceKm: 1, highlighted: true },
        { kind: 'profile', id: 'other', distanceKm: 2, highlighted: false },
      ],
      total: 2,
    })
    mockGetProfilesPublicByIds.mockResolvedValue([{ id: 'match' }, { id: 'other' }])

    await call()

    const calls = vi.mocked(mapProfileToPublic).mock.calls
    expect(calls.map(([p, dating, , restricted]) => [p.id, dating, restricted])).toEqual([
      ['match', false, true],
      ['other', false, false],
    ])
  })

  it("uses the owner shape for the viewer's own content", async () => {
    mockGetList.mockResolvedValue({
      refs: [
        { kind: 'post', id: 'po1', distanceKm: 1 },
        { kind: 'event', id: 'e1', distanceKm: 2 },
        { kind: 'community', id: 'c1', distanceKm: 3 },
      ],
      total: 3,
    })
    mockFindPosts.mockResolvedValue([{ id: 'po1', postedById: 'viewer-1' }])
    mockFindEvents.mockResolvedValue([{ id: 'e1', postedById: 'viewer-1' }])
    mockFindCommunities.mockResolvedValue([{ id: 'c1', postedById: 'viewer-1' }])

    await call()

    expect(reply.payload.items.map((i: any) => i[i.kind].mapped)).toEqual([
      'post-owner',
      'event-owner',
      'community-owner',
    ])
  })

  it('drops refs that no longer hydrate', async () => {
    mockGetList.mockResolvedValue({
      refs: [
        { kind: 'profile', id: 'p1', distanceKm: 1 },
        { kind: 'profile', id: 'gone', distanceKm: 2 },
      ],
      total: 2,
    })
    mockGetProfilesPublicByIds.mockResolvedValue([{ id: 'p1' }])

    await call()

    expect(reply.payload.items.map((i: any) => i.profile.id)).toEqual(['p1'])
    expect(reply.payload.total).toBe(2)
  })

  it('reports hasMore from offset, page size and total', async () => {
    mockGetList.mockResolvedValue({
      refs: [{ kind: 'profile', id: 'p3', distanceKm: 3 }],
      total: 5,
    })
    mockGetProfilesPublicByIds.mockResolvedValue([{ id: 'p3' }])

    await call({ ...query, limit: '1', offset: '2' })

    expect(mockGetList.mock.calls[0]![4]).toEqual({ limit: 1, offset: 2 })
    expect(reply.payload.hasMore).toBe(true)
  })

  it('returns hasMore false on the last page', async () => {
    mockGetList.mockResolvedValue({
      refs: [{ kind: 'profile', id: 'p5', distanceKm: 5 }],
      total: 5,
    })

    await call({ ...query, limit: '1', offset: '4' })

    expect(reply.payload.hasMore).toBe(false)
  })

  it('returns 500 when the lookup fails', async () => {
    mockGetList.mockRejectedValue(new Error('boom'))

    await call()

    expect(reply.statusCode).toBe(500)
  })
})
