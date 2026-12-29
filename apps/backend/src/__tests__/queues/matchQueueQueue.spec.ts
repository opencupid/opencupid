import { describe, it, expect, beforeEach, vi } from 'vitest'

const { queue, MockQueue, mockLogger } = vi.hoisted(() => {
  const queue = { add: vi.fn(), upsertJobScheduler: vi.fn() }
  return {
    queue,
    MockQueue: vi.fn(function (_name: string, _opts: unknown) {
      return queue
    }),
    mockLogger: { info: vi.fn(), error: vi.fn() },
  }
})

vi.mock('bullmq', () => ({ Queue: MockQueue }))
vi.mock('@/lib/redis', () => ({ bullConnection: {} }))
vi.mock('@/lib/logger', () => ({ logger: mockLogger }))

import { enqueueMatchQueueSync, registerMatchQueueSyncJob } from '../../queues/matchQueueQueue'

beforeEach(() => {
  queue.add.mockReset().mockResolvedValue({})
  queue.upsertJobScheduler.mockReset().mockResolvedValue({})
  mockLogger.error.mockClear()
})

describe('matchQueueQueue', () => {
  it('retries failed jobs and does not keep finished ones forever', () => {
    expect(MockQueue).toHaveBeenCalledExactlyOnceWith('match-queue-sync', {
      connection: {},
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: 'exponential', delay: 5000 },
        removeOnComplete: { age: 86400, count: 1000 },
        removeOnFail: { age: 604800, count: 1000 },
      },
    })
  })
})

describe('enqueueMatchQueueSync', () => {
  it('adds a separate job for every change, without deduplication', async () => {
    await enqueueMatchQueueSync('p1')
    await enqueueMatchQueueSync('p1')

    expect(queue.add.mock.calls).toEqual([
      ['sync-profile', { profileId: 'p1' }],
      ['sync-profile', { profileId: 'p1' }],
    ])
  })

  it('logs a failure instead of rejecting, as the change is already saved', async () => {
    const err = new Error('redis down')
    queue.add.mockRejectedValue(err)

    await expect(enqueueMatchQueueSync('p1')).resolves.toBeUndefined()

    expect(mockLogger.error).toHaveBeenCalledExactlyOnceWith(
      { err, queue: 'match-queue-sync', profileId: 'p1' },
      expect.any(String)
    )
  })
})

describe('registerMatchQueueSyncJob', () => {
  it('schedules the full sync at 03:30, after the activity distill', async () => {
    await registerMatchQueueSyncJob()

    expect(queue.upsertJobScheduler).toHaveBeenCalledExactlyOnceWith(
      'sync-all',
      { pattern: '30 3 * * *' },
      { name: 'sync-all' }
    )
  })
})
