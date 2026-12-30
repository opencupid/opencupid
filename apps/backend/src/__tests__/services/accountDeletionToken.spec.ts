import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/appconfig', () => ({
  appConfig: { UNSUBSCRIBE_SECRET: 'test-unsubscribe-secret' },
}))

import {
  ACCOUNT_DELETION_TTL_MS,
  signAccountDeletionToken,
  verifyAccountDeletionToken,
} from '@/services/email/accountDeletionToken'
import { signUnsubscribeToken, verifyUnsubscribeToken } from '@/services/email/unsubscribeToken'

describe('accountDeletionToken', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('is valid for its own user only', () => {
    const token = signAccountDeletionToken('u1')
    expect(verifyAccountDeletionToken(token, 'u1')).toBe(true)
    expect(verifyAccountDeletionToken(token, 'u2')).toBe(false)
  })

  it('works for two days', () => {
    const token = signAccountDeletionToken('u1')
    vi.advanceTimersByTime(ACCOUNT_DELETION_TTL_MS - 60_000)
    expect(verifyAccountDeletionToken(token, 'u1')).toBe(true)
    vi.advanceTimersByTime(120_000)
    expect(verifyAccountDeletionToken(token, 'u1')).toBe(false)
  })

  it('is not interchangeable with an unsubscribe token', () => {
    const unsubscribe = signUnsubscribeToken({
      userId: 'u1',
      emailHash: 'hash',
      scope: 'notifications',
    })
    expect(verifyAccountDeletionToken(unsubscribe, 'u1')).toBe(false)
    expect(verifyUnsubscribeToken(signAccountDeletionToken('u1'))).toBeNull()
  })

  it('rejects garbage', () => {
    expect(verifyAccountDeletionToken('garbage', 'u1')).toBe(false)
  })
})
