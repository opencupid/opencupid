import { describe, it, expect, beforeEach, vi } from 'vitest'
import { MockFastify, MockReply } from '../../../test-utils/fastify'

const mocks = vi.hoisted(() => ({
  content: { listForModeration: vi.fn(), existsNotDeleted: vi.fn() },
  moderation: { flag: vi.fn(), clear: vi.fn() },
  cluster: { evictAll: vi.fn() },
}))
vi.mock('@/services/userContent.service', () => ({
  UserContentService: { getInstance: () => mocks.content },
}))
vi.mock('@/services/moderation.service', () => ({
  ModerationService: { getInstance: () => mocks.moderation },
}))
vi.mock('@/services/cluster.service', () => ({
  ClusterService: { getInstance: () => mocks.cluster },
}))
vi.mock('@/api/mappers/image.mappers', () => ({
  toPublicImage: (image: { id: string }, position: number) => ({ from: image.id, position }),
}))

import adminContentRoutes from '../../../api/routes/admin/content.route'

const id = 'cmcontent0000000000001'
const target = { userContentId: id }

let fastify: MockFastify
let reply: MockReply

beforeEach(async () => {
  vi.resetAllMocks()
  mocks.content.existsNotDeleted.mockResolvedValue(true)
  mocks.moderation.flag.mockResolvedValue('flagged')
  mocks.moderation.clear.mockResolvedValue('cleared')
  fastify = new MockFastify()
  reply = new MockReply()
  await adminContentRoutes(fastify as any, {})
})

describe('GET /', () => {
  const flaggedAt = new Date('2026-12-30')
  const row = {
    id,
    kind: 'post',
    content: 'hello',
    createdAt: new Date('2026-12-01'),
    isVisible: false,
    isModerated: true,
    postedBy: { id: 'p1', publicName: 'Alice' },
    images: [{ image: { id: 'img-1' } }],
    moderationFlags: [{ reason: 'spam', flaggedAt }],
    event: null,
    community: null,
  }
  const list = (query: Record<string, string | undefined>) =>
    fastify.routes['GET /']!({ query }, reply) as Promise<unknown>

  it('defaults to every item, first page', async () => {
    mocks.content.listForModeration.mockResolvedValue({ rows: [row], total: 1, nextCursor: 'next' })

    await list({})

    expect(mocks.content.listForModeration).toHaveBeenCalledWith({
      status: 'all',
      pageSize: 24,
    })
    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toEqual({
      success: true,
      items: [
        {
          id,
          kind: 'post',
          content: 'hello',
          createdAt: row.createdAt,
          isVisible: false,
          postedBy: { id: 'p1', publicName: 'Alice' },
          images: [{ from: 'img-1', position: 0 }],
          event: null,
          community: null,
          moderation: { reason: 'spam', flaggedAt },
        },
      ],
      total: 1,
      nextCursor: 'next',
    })
  })

  it('decodes the cursor', async () => {
    mocks.content.listForModeration.mockResolvedValue({ rows: [], total: 0, nextCursor: null })

    await list({ cursor: `2026-12-01T10:00:00.123Z_${id}` })

    expect(mocks.content.listForModeration).toHaveBeenCalledWith(
      expect.objectContaining({
        cursor: { createdAt: new Date('2026-12-01T10:00:00.123Z'), id },
      })
    )
  })

  it("includes an event's venue and a community's description and contacts", async () => {
    const event = { venue: 'Park' }
    const community = {
      description: 'About us',
      contactUrl: 'https://x.example',
      contactEmail: null,
    }
    mocks.content.listForModeration.mockResolvedValue({
      rows: [
        { ...row, kind: 'event', event },
        { ...row, kind: 'community', community },
      ],
      total: 2,
      nextCursor: null,
    })

    await list({})

    expect(reply.payload.items[0]).toMatchObject({ event, community: null })
    expect(reply.payload.items[1]).toMatchObject({ event: null, community })
  })

  it('returns moderation null for items without an active flag', async () => {
    mocks.content.listForModeration.mockResolvedValue({
      rows: [{ ...row, moderationFlags: [] }],
      total: 1,
    })

    await list({})

    expect(reply.payload.items[0].moderation).toBeNull()
  })

  it.each([
    { status: 'bogus' },
    { kind: 'profile' },
    { cursor: 'x' },
    { cursor: 'nodate_x' },
    { pageSize: '101' },
  ])('rejects %o', async (query) => {
    await list(query)
    expect(reply.statusCode).toBe(400)
    expect(mocks.content.listForModeration).not.toHaveBeenCalled()
  })

  it('returns 500 when the query fails', async () => {
    mocks.content.listForModeration.mockRejectedValue(new Error('down'))
    await list({})
    expect(reply.statusCode).toBe(500)
  })
})

describe('POST /:id/block', () => {
  const block = (body: unknown, params = { id }) =>
    fastify.routes['POST /:id/block']!({ params, body }, reply) as Promise<unknown>

  it('flags the item with the trimmed reason and refreshes the map', async () => {
    await block({ reason: '  spam  ' })

    expect(mocks.moderation.flag).toHaveBeenCalledWith(target, 'spam', 'admin:manual')
    expect(mocks.cluster.evictAll).toHaveBeenCalledTimes(1)
    expect(reply.statusCode).toBe(200)
    expect(reply.payload).toEqual({ success: true })
  })

  it.each([
    ['an empty reason', { reason: '' }],
    ['a blank reason', { reason: '   ' }],
    ['a reason over 1000 characters', { reason: 'x'.repeat(1001) }],
    ['a missing body', undefined],
  ])('rejects %s', async (_name, body) => {
    await block(body)
    expect(reply.statusCode).toBe(400)
    expect(mocks.moderation.flag).not.toHaveBeenCalled()
  })

  it('returns 400 for a malformed id', async () => {
    await block({ reason: 'spam' }, { id: 'x' })
    expect(reply.statusCode).toBe(400)
  })

  it('returns 404 for a missing or deleted item', async () => {
    mocks.content.existsNotDeleted.mockResolvedValue(false)
    await block({ reason: 'spam' })
    expect(reply.statusCode).toBe(404)
    expect(mocks.moderation.flag).not.toHaveBeenCalled()
  })

  it('returns 409 when the item is already blocked', async () => {
    mocks.moderation.flag.mockResolvedValue('already_flagged')
    await block({ reason: 'spam' })
    expect(reply.statusCode).toBe(409)
    expect(mocks.cluster.evictAll).not.toHaveBeenCalled()
  })
})

describe('POST /:id/unblock', () => {
  const unblock = () =>
    fastify.routes['POST /:id/unblock']!({ params: { id } }, reply) as Promise<unknown>

  it('clears the flag and refreshes the map', async () => {
    await unblock()

    expect(mocks.moderation.clear).toHaveBeenCalledWith(target, 'admin:manual')
    expect(mocks.cluster.evictAll).toHaveBeenCalledTimes(1)
    expect(reply.statusCode).toBe(200)
  })

  it('returns 404 for a missing or deleted item', async () => {
    mocks.content.existsNotDeleted.mockResolvedValue(false)
    await unblock()
    expect(reply.statusCode).toBe(404)
    expect(mocks.moderation.clear).not.toHaveBeenCalled()
  })

  it('returns 409 when the item is not blocked', async () => {
    mocks.moderation.clear.mockResolvedValue('not_flagged')
    await unblock()
    expect(reply.statusCode).toBe(409)
    expect(mocks.cluster.evictAll).not.toHaveBeenCalled()
  })
})
