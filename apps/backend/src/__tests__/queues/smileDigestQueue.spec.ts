import { beforeEach, describe, expect, it, vi } from 'vitest'

const { queue, MockQueue } = vi.hoisted(() => {
  const queue = { add: vi.fn(), upsertJobScheduler: vi.fn() }
  return {
    queue,
    MockQueue: vi.fn(function (_name: string, _opts: unknown) {
      return queue
    }),
  }
})

vi.mock('bullmq', () => ({ Queue: MockQueue }))
vi.mock('@/lib/redis', () => ({ bullConnection: {} }))
vi.mock('@/lib/logger', () => ({ logger: { info: vi.fn() } }))

import { registerSmileDigestJob } from '../../queues/smileDigestQueue'

beforeEach(() => {
  queue.upsertJobScheduler.mockReset().mockResolvedValue({})
})

describe('smileDigestQueue', () => {
  it('retries a failed run within the same day, and schedules nothing when loaded', () => {
    expect(MockQueue).toHaveBeenCalledExactlyOnceWith('smile-digest', {
      connection: {},
      defaultJobOptions: { attempts: 3, backoff: { type: 'exponential', delay: 5000 } },
    })
    expect(queue.add).not.toHaveBeenCalled()
    expect(queue.upsertJobScheduler).not.toHaveBeenCalled()
  })

  it('schedules the digest every day at 09:00 when registered', async () => {
    await registerSmileDigestJob()

    expect(queue.upsertJobScheduler).toHaveBeenCalledExactlyOnceWith(
      'smile-digest',
      { pattern: '0 9 * * *' },
      { name: 'smile-digest' }
    )
  })
})
