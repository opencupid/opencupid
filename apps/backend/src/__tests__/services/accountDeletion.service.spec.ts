import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LoginRedirectSchema } from '@zod/user/user.dto'

const { mockIssueLoginToken, mockNotifyUser } = vi.hoisted(() => ({
  mockIssueLoginToken: vi.fn(),
  mockNotifyUser: vi.fn(),
}))
vi.mock('@/lib/appconfig', () => ({
  appConfig: { UNSUBSCRIBE_SECRET: 'test-unsubscribe-secret' },
}))
vi.mock('@/services/user.service', () => ({
  UserService: { getInstance: () => ({ issueLoginToken: mockIssueLoginToken }) },
}))
vi.mock('@/services/notifier.service', () => ({ notifierService: { notifyUser: mockNotifyUser } }))

import { sendAccountDeletionEmail } from '@/services/accountDeletion.service'
import { verifyAccountDeletionToken } from '@/services/email/accountDeletionToken'

const USER_ID = 'cmabcdefghijklmnopqrstuvw'

describe('sendAccountDeletionEmail', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockIssueLoginToken.mockResolvedValue('abc123')
  })

  it('emails a two-day login link that lands on the deletion confirmation', async () => {
    await sendAccountDeletionEmail(USER_ID)

    expect(mockIssueLoginToken).toHaveBeenCalledWith(USER_ID, 48 * 60 * 60 * 1000)
    const [userId, type, { path }] = mockNotifyUser.mock.calls[0]
    expect([userId, type]).toEqual([USER_ID, 'account_deletion'])

    const link = new URL(path, 'http://localhost')
    expect(link.pathname).toBe('/magic-link')
    expect(link.searchParams.get('token')).toBe('abc123')
    // The login page only follows redirects this schema accepts.
    const redirect = LoginRedirectSchema.parse(link.searchParams.get('redirect'))
    const target = new URL(redirect, 'http://localhost')
    expect(target.pathname).toBe('/confirm-account-deletion')
    expect(verifyAccountDeletionToken(target.searchParams.get('token')!, USER_ID)).toBe(true)
  })
})
