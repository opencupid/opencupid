import { describe, expect, it, vi } from 'vitest'
import { claimSmileNotification } from '@/services/smileNotification.service'

const redisAnswering = (answer: 'OK' | null) => ({ set: vi.fn().mockResolvedValue(answer) }) as any

describe('claimSmileNotification', () => {
  it('claims the pair for 24 hours, sender first', async () => {
    const redis = redisAnswering('OK')

    expect(await claimSmileNotification(redis, 'alice', 'bob')).toBe(true)

    expect(redis.set).toHaveBeenCalledExactlyOnceWith(
      'smile-notified:alice:bob',
      '1',
      'EX',
      24 * 60 * 60,
      'NX'
    )
  })

  it('is refused while an earlier claim lasts', async () => {
    expect(await claimSmileNotification(redisAnswering(null), 'alice', 'bob')).toBe(false)
  })

  it('does not hide a Redis failure', async () => {
    const redis = { set: vi.fn().mockRejectedValue(new Error('down')) } as any

    await expect(claimSmileNotification(redis, 'alice', 'bob')).rejects.toThrow('down')
  })
})
