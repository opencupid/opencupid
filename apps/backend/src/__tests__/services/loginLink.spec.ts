import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockIssueLoginToken } = vi.hoisted(() => ({ mockIssueLoginToken: vi.fn() }))

vi.mock('@/services/user.service', () => ({
  UserService: { getInstance: () => ({ issueLoginToken: mockIssueLoginToken }) },
}))

import { issueLoginLinkPath, LOGIN_LINK_TTL_MS, magicLinkPath } from '@/services/loginLink'

beforeEach(() => {
  mockIssueLoginToken.mockReset().mockResolvedValue('TOKEN1')
})

describe('magicLinkPath', () => {
  it.each([undefined, ''])('carries only the token when redirect is %j', (redirect) => {
    expect(magicLinkPath('TOKEN1', redirect)).toBe('/magic-link?token=TOKEN1')
  })

  it('encodes the redirect, keeping its own query intact', () => {
    const redirect = '/browse/grid?bbox=1,2,3,4&since=2026-12-30T09:00:00.000Z'

    const link = new URL(magicLinkPath('TOKEN1', redirect), 'https://example.org')

    expect(link.pathname).toBe('/magic-link')
    expect([...link.searchParams]).toEqual([
      ['token', 'TOKEN1'],
      ['redirect', redirect],
    ])
  })
})

describe('issueLoginLinkPath', () => {
  it('links with a token issued for the user, valid for 72 hours by default', async () => {
    expect(await issueLoginLinkPath('user-1', '/inbox')).toBe(
      '/magic-link?token=TOKEN1&redirect=%2Finbox'
    )
    expect(LOGIN_LINK_TTL_MS).toBe(72 * 60 * 60 * 1000)
    expect(mockIssueLoginToken).toHaveBeenCalledExactlyOnceWith('user-1', LOGIN_LINK_TTL_MS)
  })

  it('passes another lifetime through', async () => {
    await issueLoginLinkPath('user-1', '/inbox', 1000)

    expect(mockIssueLoginToken).toHaveBeenCalledExactlyOnceWith('user-1', 1000)
  })
})
