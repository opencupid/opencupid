import { beforeEach, describe, expect, it, vi } from 'vitest'

const { updateMany } = vi.hoisted(() => ({ updateMany: vi.fn() }))
vi.mock('@/lib/prisma', () => ({ prisma: { reaction: { updateMany } } }))

import { claimSmileNotification } from '@/services/smileNotification.service'

const NOW = new Date('2027-01-02T12:00:00Z')

beforeEach(() => {
  vi.useFakeTimers({ now: NOW })
  updateMany.mockReset()
  return () => vi.useRealTimers()
})

describe('claimSmileNotification', () => {
  it('claims in one statement, only without a claim from the last 24 hours', async () => {
    updateMany.mockResolvedValue({ count: 1 })

    expect(await claimSmileNotification('alice', 'bob')).toBe(true)

    expect(updateMany).toHaveBeenCalledExactlyOnceWith({
      where: {
        fromId: 'alice',
        toId: 'bob',
        OR: [{ notifiedAt: null }, { notifiedAt: { lt: new Date('2027-01-01T12:00:00Z') } }],
      },
      data: { notifiedAt: NOW },
    })
  })

  it('is refused while an earlier claim lasts', async () => {
    updateMany.mockResolvedValue({ count: 0 })
    expect(await claimSmileNotification('alice', 'bob')).toBe(false)
  })
})
