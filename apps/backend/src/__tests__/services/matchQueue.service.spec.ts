import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockPrisma } from '../../test-utils/prisma'

const { holder } = vi.hoisted(() => ({ holder: { prisma: null as any } }))

vi.mock('@/lib/prisma', () => ({
  get prisma() {
    return holder.prisma
  },
}))

import { syncAllDatingProfiles, syncProfile } from '@/services/matchQueue.service'

type Row = Record<string, any>

const EARLIER = new Date('2026-12-01T00:00:00Z')

let profiles: Row[]
let likes: Row[]
let passes: Row[]
let conversations: Row[]
let entries: Row[]

const yearsAgo = (n: number) => {
  const d = new Date()
  d.setFullYear(d.getFullYear() - n)
  return d
}

/** Any two of these fit each other, apart from gender: `f*` ids are women, others men. */
function addProfile(id: string, overrides: Row = {}) {
  const isWoman = id.startsWith('f')
  const row = {
    id,
    isActive: true,
    isOnboarded: true,
    isDatingActive: true,
    isHiddenFromResults: false,
    birthday: yearsAgo(32),
    gender: isWoman ? 'female' : 'male',
    hasKids: 'no',
    prefAgeMin: 25,
    prefAgeMax: 40,
    prefGender: [isWoman ? 'male' : 'female'],
    prefKids: ['no'],
    user: { isBlocked: false },
    blockedProfiles: [],
    blockedByProfiles: [],
    ...overrides,
  }
  profiles.push(row)
  return row
}

function block(blocker: Row, blocked: Row) {
  blocker.blockedProfiles.push({ id: blocked.id })
  blocked.blockedByProfiles.push({ id: blocker.id })
}

const entry = (viewerId: string, candidateId: string) =>
  entries.find((e) => e.viewerId === viewerId && e.candidateId === candidateId)

/** Evaluates the subset of Prisma's `where` that the service uses; throws on anything else. */
function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, cond]) => {
    if (key === 'OR') return cond.some((w: Row) => matches(row, w))
    if (!(key in row)) throw new Error(`Unknown field in where: ${key}`)
    const value = row[key]
    if (cond === null || typeof cond !== 'object') return value === cond
    if ('in' in cond) return cond.in.includes(value)
    if ('not' in cond) return value !== cond.not
    if ('none' in cond) return !value.some((v: Row) => matches(v, cond.none))
    if ('some' in cond) return value.some((v: Row) => matches(v, cond.some))
    return matches(value, cond)
  })
}

const writes = () => [
  ...holder.prisma.matchQueueEntry.createMany.mock.calls,
  ...holder.prisma.matchQueueEntry.updateMany.mock.calls,
]

beforeEach(() => {
  profiles = []
  likes = []
  passes = []
  conversations = []
  entries = []

  const prisma = createMockPrisma()
  const withQueue = () =>
    profiles.map((p) => ({ ...p, matchQueue: entries.filter((e) => e.viewerId === p.id) }))
  const find =
    (rows: () => Row[]) =>
    async ({ where }: Row) =>
      rows()
        .filter((r) => matches(r, where))
        .map((r) => ({ ...r }))

  prisma.profile.findMany.mockImplementation(find(withQueue))
  prisma.profile.findFirst.mockImplementation(
    async (args: Row) => (await find(withQueue)(args))[0] ?? null
  )
  prisma.likedProfile.findMany.mockImplementation(find(() => likes))
  prisma.hiddenProfile.findMany.mockImplementation(find(() => passes))
  prisma.conversation.findMany.mockImplementation(find(() => conversations))
  prisma.matchQueueEntry.findMany.mockImplementation(find(() => entries))
  prisma.matchQueueEntry.createMany.mockImplementation(async ({ data }: Row) => {
    for (const row of data) {
      if (entry(row.viewerId, row.candidateId)) throw new Error('Unique constraint failed')
      entries.push({
        addedAt: new Date(),
        closedAt: null,
        reopenedAt: null,
        shownAt: null,
        emailedAt: null,
        ...row,
      })
    }
  })
  prisma.matchQueueEntry.updateMany.mockImplementation(async ({ where, data }: Row) => {
    entries.filter((e) => matches(e, where)).forEach((e) => Object.assign(e, data))
  })
  holder.prisma = prisma
})

describe('syncProfile', () => {
  it('creates an open, eligible entry in each direction for a compatible pair', async () => {
    addProfile('f1')
    addProfile('m1')
    addProfile('m2', { birthday: yearsAgo(60) })

    await syncProfile('f1')

    expect(entries).toHaveLength(2)
    expect(entry('f1', 'm1')).toMatchObject({ isEligible: true, closedAt: null })
    expect(entry('m1', 'f1')).toMatchObject({ isEligible: true, closedAt: null })
  })

  it.each(['f1', 'm1'])(
    'gives a hidden profile a queue but keeps it out of others (syncing %s)',
    async (synced) => {
      addProfile('f1', { isHiddenFromResults: true })
      addProfile('m1')

      await syncProfile(synced)

      expect(entry('f1', 'm1')).toMatchObject({ isEligible: true })
      expect(entry('m1', 'f1')).toBeUndefined()
    }
  )

  it('switches off only the direction in which a profile became hidden', async () => {
    const f1 = addProfile('f1')
    addProfile('m1')
    await syncProfile('f1')

    f1.isHiddenFromResults = true
    await syncProfile('f1')

    expect(entry('f1', 'm1')!.isEligible).toBe(true)
    expect(entry('m1', 'f1')!.isEligible).toBe(false)
  })

  it('treats an empty prefKids as no preference, like areMutuallyCompatible', async () => {
    addProfile('f1', { hasKids: 'yes' })
    addProfile('m1', { prefKids: [] })
    addProfile('m2', { prefKids: ['no'] })

    await syncProfile('f1')

    expect(entry('f1', 'm1')).toMatchObject({ isEligible: true })
    expect(entry('m1', 'f1')).toMatchObject({ isEligible: true })
    expect(entry('f1', 'm2')).toBeUndefined()
    expect(entry('m2', 'f1')).toBeUndefined()
  })

  it('switches entries off with dating and back on without making anyone new again', async () => {
    const f1 = addProfile('f1')
    addProfile('m1')
    const history = { addedAt: EARLIER, shownAt: EARLIER, emailedAt: EARLIER }
    const base = { isEligible: true, closedAt: null, reopenedAt: null, ...history }
    entries.push({ viewerId: 'f1', candidateId: 'm1', ...base })
    entries.push({ viewerId: 'm1', candidateId: 'f1', ...base })

    f1.isDatingActive = false
    await syncProfile('f1')
    expect(entries).toHaveLength(2)
    expect(entries.map((e) => e.isEligible)).toEqual([false, false])

    f1.isDatingActive = true
    await syncProfile('f1')
    expect(entries).toHaveLength(2)
    for (const e of entries) expect(e).toMatchObject({ isEligible: true, ...history })
  })

  it('starts entries closed for smiled-at, passed and messaged pairs', async () => {
    addProfile('f1')
    for (const id of ['mLiked', 'mPassed', 'mStarted', 'mReceived', 'mLikedMe']) addProfile(id)
    likes.push({ fromId: 'f1', toId: 'mLiked' }, { fromId: 'mLikedMe', toId: 'f1' })
    passes.push({ fromId: 'f1', toId: 'mPassed' })
    conversations.push(
      { profileAId: 'f1', profileBId: 'mStarted', status: 'DISCARDED' },
      { profileAId: 'mReceived', profileBId: 'f1', status: 'PENDING' },
      { profileAId: 'f1', profileBId: null, status: 'ARCHIVED' }
    )

    await syncProfile('f1')

    const isClosed = (viewerId: string, candidateId: string) =>
      entry(viewerId, candidateId)!.closedAt !== null
    // A smile or pass closes only the queue of the person who made it.
    expect(isClosed('f1', 'mLiked')).toBe(true)
    expect(isClosed('mLiked', 'f1')).toBe(false)
    expect(isClosed('f1', 'mPassed')).toBe(true)
    expect(isClosed('mPassed', 'f1')).toBe(false)
    expect(isClosed('f1', 'mLikedMe')).toBe(false)
    expect(isClosed('mLikedMe', 'f1')).toBe(true)
    // A conversation closes both.
    for (const id of ['mStarted', 'mReceived']) {
      expect(isClosed('f1', id)).toBe(true)
      expect(isClosed(id, 'f1')).toBe(true)
    }
  })

  it('closes an open entry after a smile and never reopens a closed one', async () => {
    addProfile('f1')
    addProfile('m1')
    addProfile('m2')
    await syncProfile('f1')
    entry('f1', 'm2')!.closedAt = EARLIER

    likes.push({ fromId: 'f1', toId: 'm1' })
    await syncProfile('f1')

    expect(entry('f1', 'm1')!.closedAt).toBeInstanceOf(Date)
    expect(entry('m1', 'f1')!.closedAt).toBeNull()
    expect(entry('f1', 'm2')!.closedAt).toBe(EARLIER)
  })

  it.each(['f1', 'm1'])('makes a pair ineligible both ways when %s blocks', async (blockerId) => {
    const f1 = addProfile('f1')
    const m1 = addProfile('m1')
    await syncProfile('f1')

    if (blockerId === 'f1') block(f1, m1)
    else block(m1, f1)
    await syncProfile('f1')

    expect(entries.map((e) => e.isEligible)).toEqual([false, false])
  })

  it.each(['f1', 'm1'])(
    'makes entries with an admin-blocked user ineligible (syncing %s)',
    async (synced) => {
      const f1 = addProfile('f1')
      addProfile('m1')
      await syncProfile('f1')

      f1.user = { isBlocked: true }
      await syncProfile(synced)

      expect(entries.map((e) => e.isEligible)).toEqual([false, false])
    }
  )

  it('takes the queue lock inside the transaction before any other query', async () => {
    addProfile('f1')
    addProfile('m1')

    await syncProfile('f1')

    const { $transaction, $executeRaw, ...models } = holder.prisma
    expect($transaction).toHaveBeenCalledTimes(1)
    expect($executeRaw.mock.calls[0][0].join('')).toBe(
      "SELECT pg_advisory_xact_lock(hashtext('match-queue'))"
    )
    const queryOrder = Object.values(models as Record<string, Row>)
      .flatMap((model) => Object.values(model))
      .flatMap((fn) => fn.mock.invocationCallOrder)
    expect(queryOrder.length).toBeGreaterThan(0)
    expect($executeRaw.mock.invocationCallOrder[0]).toBeLessThan(Math.min(...queryOrder))
  })

  it('writes nothing on a second run', async () => {
    addProfile('f1')
    addProfile('m1')
    addProfile('m2', { isHiddenFromResults: true })
    likes.push({ fromId: 'f1', toId: 'm1' })
    await syncProfile('f1')
    const before = structuredClone(entries)
    const writesBefore = writes().length

    await syncProfile('f1')

    expect(writes()).toHaveLength(writesBefore)
    expect(entries).toEqual(before)
  })
})

describe('syncAllDatingProfiles', () => {
  it('covers dating profiles and viewers left with an eligible entry, one transaction each', async () => {
    addProfile('f1')
    addProfile('m1')
    const off = { isDatingActive: false }
    addProfile('mStale', off)
    addProfile('mSettled', off)
    addProfile('mSocial', off)
    const base = { closedAt: null, reopenedAt: null, shownAt: null, emailedAt: null }
    entries.push({ viewerId: 'mStale', candidateId: 'f1', isEligible: true, ...base })
    entries.push({ viewerId: 'mSettled', candidateId: 'f1', isEligible: false, ...base })

    expect(await syncAllDatingProfiles()).toBe(3)

    expect(holder.prisma.$transaction).toHaveBeenCalledTimes(3)
    expect(entry('mStale', 'f1')!.isEligible).toBe(false)
    expect(entry('f1', 'm1')!.isEligible).toBe(true)
    expect(entry('m1', 'f1')!.isEligible).toBe(true)
  })
})
