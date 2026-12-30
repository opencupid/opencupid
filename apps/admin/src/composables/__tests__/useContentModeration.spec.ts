import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('../useApi', () => ({ apiRequest: vi.fn() }))

import { apiRequest } from '../useApi'
import { blockContent, listContent, unblockContent } from '../useContentModeration'

const request = vi.mocked(apiRequest)

beforeEach(() => request.mockReset())

it('listContent sends the filters and turns dates into Date objects', async () => {
  request.mockResolvedValue({
    success: true,
    items: [
      {
        id: 'c1',
        kind: 'post',
        content: 'x',
        createdAt: '2026-12-01T10:00:00.000Z',
        isVisible: true,
        postedBy: { id: 'p1', publicName: 'Alice' },
        images: [],
        event: null,
        community: null,
        moderation: { reason: 'spam', flaggedAt: '2026-12-30T10:00:00.000Z' },
      },
    ],
    total: 1,
    nextCursor: 'next',
  })
  const query = { kind: 'post' as const, status: 'blocked' as const, cursor: 'prev', pageSize: 24 }

  const { items, total, nextCursor } = await listContent(query)

  expect(request).toHaveBeenCalledWith('/admin/content', { params: query })
  expect(total).toBe(1)
  expect(nextCursor).toBe('next')
  expect(items[0]!.createdAt).toEqual(new Date('2026-12-01T10:00:00Z'))
  expect(items[0]!.moderation!.flaggedAt).toEqual(new Date('2026-12-30T10:00:00Z'))
})

describe('actions', () => {
  it('blockContent posts the reason', async () => {
    await blockContent('c1', 'spam')
    expect(request).toHaveBeenCalledWith('/admin/content/c1/block', {
      method: 'POST',
      body: { reason: 'spam' },
    })
  })

  it('unblockContent posts without a body', async () => {
    await unblockContent('c1')
    expect(request).toHaveBeenCalledWith('/admin/content/c1/unblock', { method: 'POST' })
  })
})
