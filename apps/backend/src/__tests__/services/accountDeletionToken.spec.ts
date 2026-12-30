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

  it('returns the user it was issued for', () => {
    expect(verifyAccountDeletionToken(signAccountDeletionToken('u1'))).toBe('u1')
  })

  it('works for two days', () => {
    const token = signAccountDeletionToken('u1')
    vi.advanceTimersByTime(ACCOUNT_DELETION_TTL_MS - 60_000)
    expect(verifyAccountDeletionToken(token)).toBe('u1')
    vi.advanceTimersByTime(120_000)
    expect(verifyAccountDeletionToken(token)).toBeNull()
  })

  it('is not interchangeable with an unsubscribe token', () => {
    const unsubscribe = signUnsubscribeToken({
      userId: 'u1',
      emailHash: 'hash',
      scope: 'notifications',
    })
    expect(verifyAccountDeletionToken(unsubscribe)).toBeNull()
    expect(verifyUnsubscribeToken(signAccountDeletionToken('u1'))).toBeNull()
  })

  it('rejects garbage', () => {
    expect(verifyAccountDeletionToken('garbage')).toBeNull()
  })
})
