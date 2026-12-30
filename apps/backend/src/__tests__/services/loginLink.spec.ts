import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockIssueLoginToken } = vi.hoisted(() => ({ mockIssueLoginToken: vi.fn() }))
vi.mock('@/services/user.service', () => ({
  UserService: { getInstance: () => ({ issueLoginToken: mockIssueLoginToken }) },
}))

import { issueLoginLink, magicLinkPath } from '@/services/loginLink'

beforeEach(() => {
  mockIssueLoginToken.mockReset().mockResolvedValue('TOKEN1')
})

describe('magicLinkPath', () => {
  it('leaves out the redirect when there is none', () => {
    expect(magicLinkPath('TOKEN1')).toBe('/magic-link?token=TOKEN1')
  })

  it('keeps a redirect with its own query intact', () => {
    const redirect = '/browse/grid?bbox=1,2,3,4&since=2026-10-01T12:00:00.000Z'
    const link = new URL(magicLinkPath('TOKEN1', redirect), 'http://localhost')

    expect(link.pathname).toBe('/magic-link')
    expect([...link.searchParams]).toEqual([
      ['token', 'TOKEN1'],
      ['redirect', redirect],
    ])
  })
})

describe('issueLoginLink', () => {
  it('links to the redirect with a 72-hour token by default', async () => {
    expect(await issueLoginLink('user-1', '/inbox')).toBe(
      '/magic-link?token=TOKEN1&redirect=%2Finbox'
    )
    expect(mockIssueLoginToken).toHaveBeenCalledExactlyOnceWith('user-1', 72 * 60 * 60 * 1000)
  })

  it('uses the given lifetime', async () => {
    await issueLoginLink('user-1', '/inbox', 1000)

    expect(mockIssueLoginToken).toHaveBeenCalledExactlyOnceWith('user-1', 1000)
  })
})
