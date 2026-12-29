import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockPrisma } from '../../test-utils/prisma'

const { holder, appConfig, mockLogger, mockNotifyLoadedUser, mockIssueLoginToken } = vi.hoisted(
  () => ({
    holder: { prisma: null as any },
    appConfig: { ADMIN_PROFILE_ID: undefined as string | undefined },
    mockLogger: { info: vi.fn(), error: vi.fn() },
    mockNotifyLoadedUser: vi.fn(),
    mockIssueLoginToken: vi.fn(),
  })
)

vi.mock('@/lib/prisma', () => ({
  get prisma() {
    return holder.prisma
  },
}))
vi.mock('@/lib/appconfig', () => ({ appConfig }))
vi.mock('@/lib/logger', () => ({ logger: mockLogger }))
vi.mock('@/services/notifier.service', () => ({
  notifierService: { notifyLoadedUser: mockNotifyLoadedUser },
}))
vi.mock('@/services/user.service', () => ({
  UserService: { getInstance: () => ({ issueLoginToken: mockIssueLoginToken }) },
}))
// Only needed to read the queue, which the digest does not do.
vi.mock('@/services/profile.service', () => ({ ProfileService: {} }))
vi.mock('@/services/restrictedPhotoGrant', () => ({ pairEligibility: vi.fn() }))
vi.mock('@/api/mappers/profile.mappers', () => ({ mapProfileToPublic: vi.fn() }))

import { sendMatchQueueDigests } from '@/services/matchQueueDigest.service'

type Row = Record<string, any>

const NOW = new Date('2026-12-29T09:00:00Z')
const RUN = { runDate: '2026-12-29', now: NOW }
const daysAgo = (days: number) => new Date(NOW.getTime() - days * 24 * 60 * 60 * 1000)

let profiles: Row[]
let entries: Row[]

function addProfile(id: string, overrides: Row = {}, userOverrides: Row = {}) {
  profiles.push({
    id,
    isActive: true,
    isOnboarded: true,
    isDatingActive: true,
    user: {
      id: `user-${id}`,
      isActive: true,
      isBlocked: false,
      emailPreferences: [{ scope: 'reminders', granted: true }],
      ...userOverrides,
    },
    ...overrides,
  })
}

/** Adds `count` entries to the viewer's queue, never shown or emailed unless overridden. */
function addEntries(viewerId: string, count: number, overrides: Row = {}) {
  const added = Array.from({ length: count }, (_, i) => ({
    viewerId,
    candidateId: `c${entries.length + i}`,
    isEligible: true,
    closedAt: null,
    shownAt: null,
    emailedAt: null,
    reopenedAt: null,
    ...overrides,
  }))
  entries.push(...added)
  return added
}

/** Evaluates the subset of Prisma's `where` that the digest uses; throws on anything else. */
function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === 'AND') return cond.every((w: Row) => matches(row, w))
    if (!(key in row)) throw new Error(`Unknown field in where: ${key}`)
    const value = row[key]
    if (cond === null || typeof cond !== 'object') return value === cond
    const operators: Record<string, (operand: any) => boolean> = {
      in: (ids) => ids.includes(value),
      not: (other) => value !== other,
      gte: (date) => value !== null && value >= date,
      some: (w) => value.some((v: Row) => matches(v, w)),
      none: (w) => !value.some((v: Row) => matches(v, w)),
    }
    return Object.entries(cond).every(([op, operand]) => {
      if (op in operators) return operand === undefined || operators[op](operand)
      return matches(value, { [op]: operand })
    })
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  profiles = []
  entries = []
  appConfig.ADMIN_PROFILE_ID = undefined
  mockIssueLoginToken.mockReset().mockResolvedValue('TOKEN1')
  mockNotifyLoadedUser.mockReset().mockResolvedValue(undefined)

  const prisma = createMockPrisma()
  prisma.profile.findMany.mockImplementation(async ({ where, include }: Row) =>
    profiles
      .map((p) => ({ ...p, matchQueue: entries.filter((e) => e.viewerId === p.id) }))
      .filter((p) => matches(p, where))
      .map((p) => ({
        ...p,
        matchQueue: p.matchQueue.filter((e) => matches(e, include.matchQueue.where)),
      }))
  )
  prisma.matchQueueEntry.updateMany.mockImplementation(async ({ where, data }: Row) => {
    entries.filter((e) => matches(e, where)).forEach((e) => Object.assign(e, data))
  })
  holder.prisma = prisma
})

describe('sendMatchQueueDigests', () => {
  it('sends nothing for 2 new candidates', async () => {
    addProfile('p1')
    addEntries('p1', 2)

    expect(await sendMatchQueueDigests(RUN)).toBe(0)

    expect(mockIssueLoginToken).not.toHaveBeenCalled()
    expect(mockNotifyLoadedUser).not.toHaveBeenCalled()
    expect(entries.every((e) => e.emailedAt === null)).toBe(true)
  })

  it('sends one email with the count for 3 new candidates', async () => {
    addProfile('p1')
    addEntries('p1', 3)

    expect(await sendMatchQueueDigests(RUN)).toBe(1)

    expect(mockNotifyLoadedUser).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ id: 'user-p1' }),
      'match_queue_digest',
      { path: '/magic-link?token=TOKEN1&redirect=%2Fmatches', count: 3 },
      { dedupSuffix: '2026-12-29' }
    )
  })

  it('signs the recipient in with a 72-hour token', async () => {
    addProfile('p1')
    addEntries('p1', 3)

    await sendMatchQueueDigests(RUN)

    expect(mockIssueLoginToken).toHaveBeenCalledExactlyOnceWith('user-p1', 72 * 60 * 60 * 1000)
  })

  it.each([
    // The run before started later than this one, or this one starts early.
    ['2026-12-22T09:00:00.001Z', '2026-12-29T09:00:00Z', 1],
    ['2026-12-22T23:59:59.999Z', '2026-12-29T00:00:00Z', 1],
    ['2026-12-23T00:00:00Z', '2026-12-29T23:59:59.999Z', 0],
    // Across a change of clocks in Hungary.
    ['2027-03-22T23:30:00Z', '2027-03-29T09:00:00Z', 1],
  ])('compares UTC dates: emailed %s, run %s, sends %i', async (emailedAt, now, expected) => {
    addProfile('p1')
    addEntries('p1', 3)
    addEntries('p1', 1, { emailedAt: new Date(emailedAt) })

    expect(await sendMatchQueueDigests({ ...RUN, now: new Date(now) })).toBe(expected)
  })

  it.each([
    [6, 0],
    [7, 1],
  ])('%i days after the last email, sends %i', async (days, expected) => {
    addProfile('p1')
    addEntries('p1', 3)
    // The last email counts even if its candidates have since been acted on.
    addEntries('p1', 1, { emailedAt: daysAgo(days), closedAt: daysAgo(1), isEligible: false })
    addEntries('p1', 1, { emailedAt: daysAgo(30) })

    expect(await sendMatchQueueDigests(RUN)).toBe(expected)
    expect(mockNotifyLoadedUser).toHaveBeenCalledTimes(expected)
  })

  it.each([
    ['shown', { shownAt: daysAgo(1) }],
    ['emailed', { emailedAt: daysAgo(10) }],
    ['closed', { closedAt: daysAgo(1) }],
    ['ineligible', { isEligible: false }],
    ['reopened', { reopenedAt: daysAgo(1) }],
  ])('does not count %s entries', async (_, overrides) => {
    addProfile('p1')
    addEntries('p1', 2)
    addEntries('p1', 5, overrides)

    expect(await sendMatchQueueDigests(RUN)).toBe(0)
    expect(mockNotifyLoadedUser).not.toHaveBeenCalled()
  })

  const excluded: [string, Row, Row][] = [
    ['dating off', { isDatingActive: false }, {}],
    ['an inactive profile', { isActive: false }, {}],
    ['an unfinished onboarding', { isOnboarded: false }, {}],
    ['a blocked account', {}, { isBlocked: true }],
    ['a deactivated account', {}, { isActive: false }],
    ['reminders off', {}, { emailPreferences: [{ scope: 'reminders', granted: false }] }],
    ['only other emails on', {}, { emailPreferences: [{ scope: 'notifications', granted: true }] }],
  ]

  it.each(excluded)('sends nothing to someone with %s, even if chosen', async (_, p, user) => {
    addProfile('p1', p, user)
    addEntries('p1', 3)

    expect(await sendMatchQueueDigests({ ...RUN, profileIds: ['p1'] })).toBe(0)
    expect(mockNotifyLoadedUser).not.toHaveBeenCalled()
  })

  it.each([undefined, ['system', 'p1']])(
    'leaves out the system profile (chosen: %s)',
    async (profileIds) => {
      appConfig.ADMIN_PROFILE_ID = 'system'
      for (const id of ['system', 'p1']) {
        addProfile(id)
        addEntries(id, 3)
      }
      const onRecipient = vi.fn()

      expect(await sendMatchQueueDigests({ ...RUN, profileIds, onRecipient })).toBe(1)
      expect(onRecipient).toHaveBeenCalledExactlyOnceWith('p1', 3)
    }
  )

  it('only emails chosen profiles, which still need 3 new candidates', async () => {
    for (const id of ['p1', 'p2', 'p3']) addProfile(id)
    addEntries('p1', 3)
    addEntries('p2', 2)
    addEntries('p3', 3)
    const onRecipient = vi.fn()

    await sendMatchQueueDigests({ ...RUN, profileIds: ['p1', 'p2'], onRecipient })

    expect(onRecipient).toHaveBeenCalledExactlyOnceWith('p1', 3)
  })

  it('marks exactly the counted entries as emailed, after dispatching', async () => {
    addProfile('p1')
    addProfile('p2')
    const counted = addEntries('p1', 3)
    const others = [
      ...addEntries('p1', 1, { shownAt: daysAgo(1) }),
      ...addEntries('p1', 1, { reopenedAt: daysAgo(1) }),
      ...addEntries('p1', 1, { isEligible: false }),
      ...addEntries('p1', 1, { closedAt: daysAgo(1) }),
      ...addEntries('p2', 2),
      // The same candidate in someone else's queue.
      ...addEntries('p2', 1, { candidateId: counted[0].candidateId, shownAt: daysAgo(1) }),
    ]
    // New between counting and marking: it was not in the email.
    mockNotifyLoadedUser.mockImplementation(async () => {
      expect(counted.every((e) => e.emailedAt === null)).toBe(true)
      others.push(...addEntries('p1', 1))
    })

    await sendMatchQueueDigests(RUN)

    expect(counted.map((e) => e.emailedAt)).toEqual([NOW, NOW, NOW])
    expect(others.map((e) => e.emailedAt)).toEqual(others.map(() => null))
  })

  it('reports but writes and sends nothing on a dry run', async () => {
    addProfile('p1')
    addEntries('p1', 4)
    const onRecipient = vi.fn()

    expect(await sendMatchQueueDigests({ ...RUN, dryRun: true, onRecipient })).toBe(1)

    expect(onRecipient).toHaveBeenCalledExactlyOnceWith('p1', 4)
    expect(mockIssueLoginToken).not.toHaveBeenCalled()
    expect(mockNotifyLoadedUser).not.toHaveBeenCalled()
    expect(holder.prisma.matchQueueEntry.updateMany).not.toHaveBeenCalled()
  })

  it('emails the others when one recipient fails, then fails so that the job is retried', async () => {
    for (const id of ['p1', 'p2', 'p3']) {
      addProfile(id)
      addEntries(id, 3)
    }
    mockNotifyLoadedUser.mockImplementation(async (user: Row) => {
      if (user.id === 'user-p2') throw new Error('redis down')
    })

    await expect(sendMatchQueueDigests(RUN)).rejects.toThrow('1 of 3 match queue digests failed')
    expect(mockLogger.error).toHaveBeenCalledExactlyOnceWith(
      { err: expect.any(Error), profileId: 'p2', runDate: '2026-12-29' },
      expect.any(String)
    )

    const emailed = (id: string) => entries.filter((e) => e.viewerId === id && e.emailedAt).length
    expect([emailed('p1'), emailed('p2'), emailed('p3')]).toEqual([3, 0, 3])

    mockNotifyLoadedUser.mockReset()
    expect(await sendMatchQueueDigests(RUN)).toBe(1)
    expect(mockNotifyLoadedUser.mock.calls.map(([user]) => user.id)).toEqual(['user-p2'])
  })

  it('repeats the same dispatch when marking failed, so the retry is dropped as a duplicate', async () => {
    addProfile('p1')
    addEntries('p1', 3)
    holder.prisma.matchQueueEntry.updateMany.mockRejectedValueOnce(new Error('db down'))

    await expect(sendMatchQueueDigests(RUN)).rejects.toThrow()
    await sendMatchQueueDigests(RUN)

    const [first, second] = mockNotifyLoadedUser.mock.calls
    expect(second).toEqual(first)
    expect(entries.every((e) => e.emailedAt === NOW)).toBe(true)
  })
})
