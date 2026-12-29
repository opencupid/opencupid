import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { Job } from 'bullmq'

vi.mock('../../services/matchQueue.service', () => ({
  syncProfile: vi.fn(),
  syncAllDatingProfiles: vi.fn(),
}))

import { processMatchQueueSyncJob } from '../../workers/matchQueueWorker'
import { syncAllDatingProfiles, syncProfile } from '../../services/matchQueue.service'
import type { MatchQueueJobData } from '../../queues/matchQueueQueue'

const NO_CHANGES = { added: 0, enabled: 0, disabled: 0, closed: 0 }

const makeJob = (data: MatchQueueJobData) =>
  ({ data, log: vi.fn(), updateProgress: vi.fn() }) as unknown as Job<MatchQueueJobData>

beforeEach(() => {
  vi.mocked(syncProfile).mockReset().mockResolvedValue(NO_CHANGES)
  vi.mocked(syncAllDatingProfiles).mockReset().mockResolvedValue(42)
})

describe('processMatchQueueSyncJob', () => {
  it('syncs one profile when given its id and logs what changed', async () => {
    vi.mocked(syncProfile).mockResolvedValue({ added: 4, enabled: 3, disabled: 2, closed: 1 })
    const job = makeJob({ profileId: 'p1' })
    await processMatchQueueSyncJob(job)

    expect(syncProfile).toHaveBeenCalledExactlyOnceWith('p1')
    expect(syncAllDatingProfiles).not.toHaveBeenCalled()
    expect(job.log).toHaveBeenCalledExactlyOnceWith(
      'synced p1: 4 added, 3 enabled, 2 disabled, 1 closed'
    )
  })

  it('syncs everyone without an id and logs how many', async () => {
    const job = makeJob({})
    await processMatchQueueSyncJob(job)

    expect(syncAllDatingProfiles).toHaveBeenCalledOnce()
    expect(syncProfile).not.toHaveBeenCalled()
    expect(job.log).toHaveBeenCalledWith(expect.stringContaining('42'))
  })

  it('logs each profile and reports progress during a full sync', async () => {
    vi.mocked(syncAllDatingProfiles).mockImplementation(async ({ onSynced, onProgress } = {}) => {
      for (const [i, id] of ['p1', 'p2'].entries()) {
        await onSynced?.(id, { ...NO_CHANGES, added: i })
        await onProgress?.(i + 1, 2)
      }
      return 2
    })
    const job = makeJob({})
    await processMatchQueueSyncJob(job)

    expect(vi.mocked(job.log).mock.calls.flat()).toEqual([
      'synced p1: 0 added, 0 enabled, 0 disabled, 0 closed',
      'synced p2: 1 added, 0 enabled, 0 disabled, 0 closed',
      'Done — 2 profile(s)',
    ])
    expect(vi.mocked(job.updateProgress).mock.calls.flat()).toEqual([50, 100])
  })

  it('fails the job when a sync throws, so that it is retried', async () => {
    vi.mocked(syncAllDatingProfiles).mockRejectedValue(new Error('profile deleted'))
    await expect(processMatchQueueSyncJob(makeJob({}))).rejects.toThrow('profile deleted')
  })
})
