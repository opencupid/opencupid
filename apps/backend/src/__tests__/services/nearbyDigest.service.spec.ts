import { beforeEach, describe, expect, it, vi } from 'vitest'

const { mockPrisma, mockNotifyLoadedUser, mockIssueLoginToken } = vi.hoisted(() => ({
  mockPrisma: {
    profile: { findMany: vi.fn() },
    nearbySignupNotification: { create: vi.fn() },
  },
  mockNotifyLoadedUser: vi.fn(),
  mockIssueLoginToken: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({ prisma: mockPrisma }))
vi.mock('@/services/notifier.service', () => ({
  notifierService: { notifyLoadedUser: mockNotifyLoadedUser },
}))
vi.mock('@/services/user.service', () => ({
  UserService: { getInstance: () => ({ issueLoginToken: mockIssueLoginToken }) },
}))
vi.mock('@/db/includes/blocklistWhereClause', () => ({
  blocklistWhereClause: (id: string) => ({ blocklistFor: id }),
}))

import {
  boundingBox,
  gridPath,
  referenceTime,
  sendNearbyDigests,
  sendsThisSpell,
  DORMANT_DAYS,
  MAX_SENDS_PER_SPELL,
} from '@/services/nearbyDigest.service'
import { LOGIN_LINK_TTL_MS } from '@/services/loginLink'
import { socialVisibleWhere } from '@/services/profileMatch.service'

const NOW = new Date('2026-11-23T09:00:00Z')
const LAST_SEEN = new Date('2026-10-01T12:00:00Z')
const BUDAPEST = { lat: 47.4979, lon: 19.0402 }

function recipient(overrides: Record<string, unknown> = {}) {
  return {
    id: 'recipient',
    ...BUDAPEST,
    user: { id: 'user-r', profile: { publicName: 'R' } },
    activitySummary: { lastSeenAt: LAST_SEEN },
    nearbySignupNotifications: [],
    ...overrides,
  }
}

/** Points roughly `km` north of Budapest. */
function neighbour(id: string, km: number) {
  return { id, lat: BUDAPEST.lat + km / 111.2, lon: BUDAPEST.lon }
}

function mockRun(recipients: unknown[], candidates: unknown[]) {
  mockPrisma.profile.findMany.mockImplementation(async (args: any) =>
    args.include ? recipients : candidates
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  mockPrisma.profile.findMany.mockReset()
  mockIssueLoginToken.mockResolvedValue('TOKEN1')
})

describe('pure helpers', () => {
  it('referenceTime is the later of the last visit and the last digest', () => {
    const later = new Date('2026-11-16T09:00:00Z')
    expect(referenceTime(LAST_SEEN, [])).toEqual(LAST_SEEN)
    expect(referenceTime(LAST_SEEN, [later, new Date('2026-11-09T09:00:00Z')])).toEqual(later)
  })

  it('sendsThisSpell only counts digests after the last visit, so a visit resets it', () => {
    const before = new Date('2026-09-01T00:00:00Z')
    const after = new Date('2026-11-16T00:00:00Z')
    expect(sendsThisSpell(LAST_SEEN, [after, before])).toBe(1)
    expect(sendsThisSpell(new Date('2026-11-20T00:00:00Z'), [after, before])).toBe(0)
  })

  it('gridPath opens the browse grid on the 25 km box, new people since the reference time', () => {
    const box = boundingBox(BUDAPEST.lat, BUDAPEST.lon, 25)
    const bbox = [box.lon.gte, box.lat.gte, box.lon.lte, box.lat.lte]
      .map((n) => n.toFixed(4))
      .join(',')
    expect(gridPath(BUDAPEST.lat, BUDAPEST.lon, LAST_SEEN)).toBe(
      `/browse/grid?bbox=${bbox}&since=2026-10-01T12:00:00.000Z`
    )
  })

  it('boundingBox contains every point within the distance', () => {
    const box = boundingBox(BUDAPEST.lat, BUDAPEST.lon, 25)
    const east = BUDAPEST.lon + 25 / (111.2 * Math.cos((BUDAPEST.lat * Math.PI) / 180))
    expect(box.lat.lte).toBeGreaterThanOrEqual(neighbour('n', 25).lat)
    expect(box.lon.lte).toBeGreaterThanOrEqual(east)
    expect(box.lat.gte).toBeLessThan(BUDAPEST.lat)
  })
})

const REMINDERS_GRANTED = {
  user: { isActive: true, emailPreferences: { some: { scope: 'reminders', granted: true } } },
}

describe('sendNearbyDigests', () => {
  it('selects dormant, located profiles whose users receive reminder emails', async () => {
    mockRun([], [])
    await sendNearbyDigests({ runDate: '2026-11-23', now: NOW })

    const { where, include } = mockPrisma.profile.findMany.mock.calls[0][0]
    const cutoff = new Date(NOW.getTime() - DORMANT_DAYS * 24 * 60 * 60 * 1000)
    expect(where.activitySummary).toEqual({ lastSeenAt: { lt: cutoff } })
    expect(where.isSocialActive).toBe(true)
    expect(where.AND).toContainEqual(REMINDERS_GRANTED)
    expect(include.nearbySignupNotifications.take).toBe(MAX_SENDS_PER_SPELL)
    expect(include.user.include.emailPreferences).toEqual({
      select: { scope: true, granted: true },
    })
  })

  it('considers every profile when no cohort is given', async () => {
    mockRun([], [])
    await sendNearbyDigests({ runDate: '2026-11-23', now: NOW })

    expect(mockPrisma.profile.findMany.mock.calls[0][0].where).not.toHaveProperty('id')
  })

  it('narrows a cohort run to the given profiles without relaxing eligibility', async () => {
    mockRun([], [])
    await sendNearbyDigests({ runDate: '2026-11-23', now: NOW, profileIds: ['p1', 'p2'] })

    const { where } = mockPrisma.profile.findMany.mock.calls[0][0]
    expect(where.id).toEqual({ in: ['p1', 'p2'] })
    expect(where.AND).toContainEqual(REMINDERS_GRANTED)
  })

  it('looks for new neighbours with the browse filter, blocklist, reference time and box', async () => {
    const lastDigest = new Date('2026-10-15T09:00:00Z')
    mockRun([recipient({ nearbySignupNotifications: [{ sentAt: lastDigest }] })], [])
    await sendNearbyDigests({ runDate: '2026-11-23', now: NOW })

    const { where } = mockPrisma.profile.findMany.mock.calls[1][0]
    const { lat: _lat, lon: _lon, ...visibleWithoutLocation } = socialVisibleWhere
    expect(where).toMatchObject({
      ...visibleWithoutLocation,
      blocklistFor: 'recipient',
      id: { not: 'recipient' },
      createdAt: { gt: lastDigest },
    })
    expect(where.lat).toEqual(boundingBox(BUDAPEST.lat, BUDAPEST.lon, 25).lat)
    expect(where.lon).toEqual(boundingBox(BUDAPEST.lat, BUDAPEST.lon, 25).lon)
  })

  it('encodes the grid deep link once, with no encoded characters in the path', async () => {
    mockRun([recipient()], [neighbour('a', 1), neighbour('b', 1), neighbour('c', 1)])
    await sendNearbyDigests({ runDate: '2026-11-23', now: NOW })

    const { path } = mockNotifyLoadedUser.mock.calls[0][2]
    const [pathname, search] = path.split('?')
    // Traefik rejects encoded characters in the path (#1726); the query is not checked.
    expect(pathname).toBe('/magic-link')
    expect(search).not.toContain('%25')
    expect(new URLSearchParams(search).get('redirect')).toBe(
      gridPath(BUDAPEST.lat, BUDAPEST.lon, LAST_SEEN)
    )
  })

  it('emails and logs a recipient with at least 3 new people within 25 km', async () => {
    mockRun(
      [recipient()],
      [neighbour('a', 2), neighbour('b', 10), neighbour('c', 24), neighbour('far', 30)]
    )

    const count = await sendNearbyDigests({ runDate: '2026-11-23', now: NOW })

    expect(count).toBe(1)
    expect(mockNotifyLoadedUser).toHaveBeenCalledWith(
      { id: 'user-r', profile: { publicName: 'R' } },
      'nearby_digest',
      {
        path: `/magic-link?${new URLSearchParams({
          token: 'TOKEN1',
          redirect: gridPath(BUDAPEST.lat, BUDAPEST.lon, LAST_SEEN),
        })}`,
        count: 3,
      },
      { dedupSuffix: '2026-11-23' }
    )
    expect(mockPrisma.nearbySignupNotification.create).toHaveBeenCalledWith({
      data: { profileId: 'recipient', newCount: 3, newProfileIds: ['a', 'b', 'c'] },
    })
  })

  it('signs the recipient in from the email with a 72-hour login token', async () => {
    mockRun([recipient()], [neighbour('a', 1), neighbour('b', 1), neighbour('c', 1)])

    await sendNearbyDigests({ runDate: '2026-11-23', now: NOW })

    expect(LOGIN_LINK_TTL_MS).toBe(72 * 60 * 60 * 1000)
    // By id: the service reads the current token, not the run's snapshot of the user.
    expect(mockIssueLoginToken).toHaveBeenCalledWith('user-r', LOGIN_LINK_TTL_MS)
  })

  it('issues the login token before dispatching the email', async () => {
    const order: string[] = []
    mockIssueLoginToken.mockImplementation(async () => {
      order.push('token')
      return 'TOKEN1'
    })
    mockNotifyLoadedUser.mockImplementation(async () => order.push('dispatch'))
    mockRun([recipient()], [neighbour('a', 1), neighbour('b', 1), neighbour('c', 1)])

    await sendNearbyDigests({ runDate: '2026-11-23', now: NOW })

    expect(order).toEqual(['token', 'dispatch'])
  })

  it('issues no login token for a recipient who does not qualify', async () => {
    mockRun([recipient()], [neighbour('a', 1), neighbour('b', 1)])

    await sendNearbyDigests({ runDate: '2026-11-23', now: NOW })

    expect(mockIssueLoginToken).not.toHaveBeenCalled()
  })

  it('dispatches the email before writing the log row', async () => {
    const order: string[] = []
    mockNotifyLoadedUser.mockImplementation(async () => order.push('dispatch'))
    mockPrisma.nearbySignupNotification.create.mockImplementation(async () => order.push('log'))
    mockRun([recipient()], [neighbour('a', 1), neighbour('b', 1), neighbour('c', 1)])

    await sendNearbyDigests({ runDate: '2026-11-23', now: NOW })

    expect(order).toEqual(['dispatch', 'log'])
  })

  it('skips a recipient with fewer than 3 new people nearby', async () => {
    mockRun([recipient()], [neighbour('a', 1), neighbour('b', 1), neighbour('far', 40)])

    expect(await sendNearbyDigests({ runDate: '2026-11-23', now: NOW })).toBe(0)
    expect(mockNotifyLoadedUser).not.toHaveBeenCalled()
  })

  it('skips a recipient who already got the maximum digests this spell', async () => {
    const sends = ['2026-10-16', '2026-10-09', '2026-10-02'].map((d) => ({
      sentAt: new Date(`${d}T09:00:00Z`),
    }))
    mockRun([recipient({ nearbySignupNotifications: sends })], [])

    expect(await sendNearbyDigests({ runDate: '2026-11-23', now: NOW })).toBe(0)
    // No neighbour query at all for a capped recipient.
    expect(mockPrisma.profile.findMany).toHaveBeenCalledTimes(1)
  })

  it('skips a visit-dormant recipient whose last digest is less than the dormancy window ago', async () => {
    const sends = [{ sentAt: new Date(NOW.getTime() - (DORMANT_DAYS - 1) * 24 * 60 * 60 * 1000) }]
    mockRun([recipient({ nearbySignupNotifications: sends })], [])

    expect(await sendNearbyDigests({ runDate: '2026-11-23', now: NOW })).toBe(0)
    // Gated before any neighbour query.
    expect(mockPrisma.profile.findMany).toHaveBeenCalledTimes(1)
  })

  it('digests again once the dormancy window has passed since the last digest', async () => {
    const sends = [{ sentAt: new Date(NOW.getTime() - (DORMANT_DAYS + 1) * 24 * 60 * 60 * 1000) }]
    mockRun(
      [recipient({ nearbySignupNotifications: sends })],
      [neighbour('a', 1), neighbour('b', 1), neighbour('c', 1)]
    )

    expect(await sendNearbyDigests({ runDate: '2026-11-23', now: NOW })).toBe(1)
  })

  it('skips a profile without an activity summary', async () => {
    mockRun([recipient({ activitySummary: null })], [])

    expect(await sendNearbyDigests({ runDate: '2026-11-23', now: NOW })).toBe(0)
    expect(mockPrisma.profile.findMany).toHaveBeenCalledTimes(1)
  })

  it('reports progress after every checked profile, qualified or not', async () => {
    const qualifies = recipient({ id: 'near' })
    const tooFew = recipient({ id: 'far', lat: 0, lon: 0 })
    mockRun([qualifies, tooFew], [neighbour('a', 1), neighbour('b', 1), neighbour('c', 1)])
    const onProgress = vi.fn()

    const count = await sendNearbyDigests({ runDate: '2026-11-23', now: NOW, onProgress })

    expect(count).toBe(1)
    expect(onProgress.mock.calls).toEqual([
      [1, 2],
      [2, 2],
    ])
  })

  it('reports but neither sends nor writes on a dry run', async () => {
    mockRun([recipient()], [neighbour('a', 1), neighbour('b', 1), neighbour('c', 1)])
    const onRecipient = vi.fn()

    const count = await sendNearbyDigests({
      runDate: '2026-11-23',
      now: NOW,
      dryRun: true,
      onRecipient,
    })

    expect(count).toBe(1)
    expect(onRecipient).toHaveBeenCalledWith('recipient', 3)
    expect(mockIssueLoginToken).not.toHaveBeenCalled()
    expect(mockNotifyLoadedUser).not.toHaveBeenCalled()
    expect(mockPrisma.nearbySignupNotification.create).not.toHaveBeenCalled()
  })
})
