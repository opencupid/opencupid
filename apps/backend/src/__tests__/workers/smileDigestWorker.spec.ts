import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockSend } = vi.hoisted(() => ({ mockSend: vi.fn() }))
vi.mock('@/services/smileDigest.service', () => ({ sendSmileDigests: mockSend }))

import { processSmileDigestJob } from '../../workers/smileDigestWorker'

beforeEach(() => {
  mockSend.mockReset()
})

describe('smileDigestWorker', () => {
  it('runs for the current time and logs each recipient', async () => {
    mockSend.mockImplementation(async (_now, onRecipient) => {
      await onRecipient('p1', 4)
      return 1
    })
    const job = { log: vi.fn() }

    await processSmileDigestJob(job)

    expect(mockSend).toHaveBeenCalledExactlyOnceWith(expect.any(Date), expect.any(Function))
    expect(job.log.mock.calls.flat()).toEqual(['queued email for p1: 4 new', 'Done — 1 email(s)'])
  })

  it('fails the job when the run fails', async () => {
    mockSend.mockRejectedValue(new Error('1 of 3 failed'))
    await expect(processSmileDigestJob({ log: vi.fn() })).rejects.toThrow('1 of 3 failed')
  })
})
