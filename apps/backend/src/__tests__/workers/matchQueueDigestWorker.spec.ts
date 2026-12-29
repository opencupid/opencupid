import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockSend } = vi.hoisted(() => ({ mockSend: vi.fn() }))
vi.mock('@/services/matchQueueDigest.service', () => ({ sendMatchQueueDigests: mockSend }))

import { jobDataSchema, processMatchQueueDigestJob } from '../../workers/matchQueueDigestWorker'

const fakeJob = (data: unknown) => ({ data, log: vi.fn() }) as any

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-29T09:00:05Z'))
  mockSend.mockReset().mockResolvedValue(0)
})

afterEach(() => {
  vi.useRealTimers()
})

describe('matchQueueDigestWorker', () => {
  it('rejects a non-boolean dryRun rather than guessing', () => {
    expect(() => jobDataSchema.parse({ dryRun: 'false' })).toThrow()
  })

  it('rejects an empty list of profiles, which would read as everyone', () => {
    expect(() => jobDataSchema.parse({ profileIds: [] })).toThrow()
  })

  it.each([{}, undefined])("does a real run for today's UTC date by default", async (data) => {
    await processMatchQueueDigestJob(fakeJob(data))

    expect(mockSend).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        runDate: '2026-12-29',
        now: new Date('2026-12-29T09:00:05Z'),
        dryRun: false,
        profileIds: undefined,
      })
    )
  })

  it('passes the options through and logs each recipient', async () => {
    mockSend.mockImplementation(async ({ onRecipient }) => {
      await onRecipient('p1', 4)
      return 1
    })
    const job = fakeJob({ dryRun: true, profileIds: ['p1', 'p2'] })

    await processMatchQueueDigestJob(job)

    expect(mockSend).toHaveBeenCalledWith(
      expect.objectContaining({ dryRun: true, profileIds: ['p1', 'p2'] })
    )
    expect(job.log.mock.calls.flat()).toEqual([
      'Run 2026-12-29 (dry run), 2 profile(s)',
      'would send digest for p1: 4 new',
      'Done — 1 digest(s)',
    ])
  })

  it('fails the job when the run fails', async () => {
    mockSend.mockRejectedValue(new Error('1 of 3 failed'))

    await expect(processMatchQueueDigestJob(fakeJob({}))).rejects.toThrow('1 of 3 failed')
  })
})
