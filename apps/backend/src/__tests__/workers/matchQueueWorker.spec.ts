import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { Job } from 'bullmq'

vi.mock('../../services/matchQueue.service', () => ({
  syncProfile: vi.fn(),
  syncAllDatingProfiles: vi.fn(),
}))

import { processMatchQueueSyncJob } from '../../workers/matchQueueWorker'
import { syncAllDatingProfiles, syncProfile } from '../../services/matchQueue.service'
import type { MatchQueueJobData } from '../../queues/matchQueueQueue'

const makeJob = (data: MatchQueueJobData) =>
  ({ data, log: vi.fn() }) as unknown as Job<MatchQueueJobData>

beforeEach(() => {
  vi.mocked(syncProfile).mockReset().mockResolvedValue(undefined)
  vi.mocked(syncAllDatingProfiles).mockReset().mockResolvedValue(42)
})

describe('processMatchQueueSyncJob', () => {
  it('syncs one profile when given its id', async () => {
    await processMatchQueueSyncJob(makeJob({ profileId: 'p1' }))

    expect(syncProfile).toHaveBeenCalledExactlyOnceWith('p1')
    expect(syncAllDatingProfiles).not.toHaveBeenCalled()
  })

  it('syncs everyone without an id and logs how many', async () => {
    const job = makeJob({})
    await processMatchQueueSyncJob(job)

    expect(syncAllDatingProfiles).toHaveBeenCalledOnce()
    expect(syncProfile).not.toHaveBeenCalled()
    expect(job.log).toHaveBeenCalledWith(expect.stringContaining('42'))
  })

  it('fails the job when a sync throws, so that it is retried', async () => {
    vi.mocked(syncAllDatingProfiles).mockRejectedValue(new Error('profile deleted'))
    await expect(processMatchQueueSyncJob(makeJob({}))).rejects.toThrow('profile deleted')
  })
})
