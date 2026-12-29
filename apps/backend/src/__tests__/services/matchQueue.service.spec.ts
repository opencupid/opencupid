import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockPrisma } from '../../test-utils/prisma'

const { holder } = vi.hoisted(() => ({ holder: { prisma: null as any } }))

vi.mock('@/lib/prisma', () => ({
  get prisma() {
    return holder.prisma
  },
}))

// The smile and pass flows run for real against the rows below; what they
// return, and the messaging side of a match, is covered in their own specs.
vi.mock('@/services/messaging.service', () => ({
  MessageService: { getInstance: () => ({ acceptConversationOnMatch: vi.fn() }) },
}))
vi.mock('@/services/restrictedPhotoGrant', () => ({
  pairEligibility: async () => () => false,
  withVisibleImages: (p: unknown) => p,
}))
vi.mock('@/api/mappers/profile.mappers', () => ({ mapProfileSummary: (p: unknown) => p }))

import { InteractionService } from '@/services/interaction.service'
import {
  closeEntry,
  closePair,
  disablePair,
  reopenAfterSmile,
  syncAllDatingProfiles,
  syncProfile,
} from '@/services/matchQueue.service'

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
  const first = (rows: () => Row[]) => async (args: Row) => (await find(rows)(args))[0] ?? null
  prisma.profile.findUnique.mockImplementation(first(withQueue))
  prisma.profile.findUniqueOrThrow.mockImplementation(first(withQueue))
  prisma.conversation.findFirst.mockImplementation(first(() => conversations))
  prisma.matchQueueEntry.findFirst.mockImplementation(first(() => entries))
  const pairTable = (rows: () => Row[]) => {
    const at = ({ fromId, toId }: Row) =>
      rows().find((r) => r.fromId === fromId && r.toId === toId) ?? null
    return {
      findUnique: async ({ where }: Row) => at(where.fromId_toId),
      upsert: async ({ where, update, create }: Row) => {
        const row = at(where.fromId_toId)
        if (row) return Object.assign(row, update)
        const created = { createdAt: new Date(), ...create }
        rows().push(created)
        return created
      },
      deleteMany: async ({ where }: Row) => {
        const gone = rows().filter((r) => matches(r, where))
        gone.forEach((r) => rows().splice(rows().indexOf(r), 1))
        return { count: gone.length }
      },
    }
  }
  const likeTable = pairTable(() => likes)
  prisma.likedProfile.findUnique.mockImplementation(likeTable.findUnique)
  prisma.likedProfile.upsert.mockImplementation(likeTable.upsert)
  prisma.likedProfile.deleteMany.mockImplementation(likeTable.deleteMany)
  const passTable = pairTable(() => passes)
  prisma.hiddenProfile.upsert.mockImplementation(passTable.upsert)
  prisma.hiddenProfile.deleteMany.mockImplementation(passTable.deleteMany)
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
    addProfile('m2')
    const history = { addedAt: EARLIER, shownAt: EARLIER, emailedAt: EARLIER }
    const base = { isEligible: true, closedAt: null, reopenedAt: null, ...history }
    entries.push({ viewerId: 'f1', candidateId: 'm1', ...base })
    entries.push({ viewerId: 'm1', candidateId: 'f1', ...base })
    // Closed with no smile, pass or conversation left to close it again.
    entries.push({ viewerId: 'f1', candidateId: 'm2', ...base, closedAt: EARLIER })
    entries.push({ viewerId: 'm2', candidateId: 'f1', ...base })

    f1.isDatingActive = false
    expect(await syncProfile('f1')).toEqual({ added: 0, enabled: 0, disabled: 4, closed: 0 })
    expect(entries).toHaveLength(4)
    expect(entries.every((e) => !e.isEligible)).toBe(true)

    f1.isDatingActive = true
    expect(await syncProfile('f1')).toEqual({ added: 0, enabled: 4, disabled: 0, closed: 0 })
    expect(entries).toHaveLength(4)
    for (const e of entries) expect(e).toMatchObject({ isEligible: true, ...history })
    expect(entry('f1', 'm2')!.closedAt).toBe(EARLIER)
    expect(entry('f1', 'm1')!.closedAt).toBeNull()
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

  it('keeps the closing time of an entry closed after the sync read it', async () => {
    addProfile('f1')
    addProfile('m1')
    await syncProfile('f1')
    likes.push({ fromId: 'f1', toId: 'm1' })
    holder.prisma.conversation.findMany.mockImplementationOnce(async () => {
      entry('f1', 'm1')!.closedAt = EARLIER
      return []
    })

    await syncProfile('f1')

    expect(entry('f1', 'm1')!.closedAt).toBe(EARLIER)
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
  it('reports the changes and the progress after each profile', async () => {
    addProfile('f1')
    addProfile('m1')
    const onSynced = vi.fn()
    const onProgress = vi.fn()

    await syncAllDatingProfiles({ onSynced, onProgress })

    const none = { added: 0, enabled: 0, disabled: 0, closed: 0 }
    expect(onSynced.mock.calls).toEqual([
      ['f1', { ...none, added: 2 }],
      ['m1', none],
    ])
    expect(onProgress.mock.calls).toEqual([
      [1, 2],
      [2, 2],
    ])
  })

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

describe('closing and disabling entries', () => {
  beforeEach(async () => {
    for (const id of ['f1', 'f2', 'm1', 'm2']) addProfile(id)
    await syncProfile('f1')
    await syncProfile('f2')
  })

  const changed = (isChanged: (e: Row) => boolean) =>
    entries.filter(isChanged).map((e) => `${e.viewerId}>${e.candidateId}`)

  it("closeEntry closes only the viewer's entry", async () => {
    await closeEntry(holder.prisma, 'f1', 'm1')
    expect(changed((e) => e.closedAt)).toEqual(['f1>m1'])
  })

  it('closePair closes both entries of the pair and no others', async () => {
    await closePair(holder.prisma, 'f1', 'm1')
    expect(changed((e) => e.closedAt)).toEqual(['f1>m1', 'm1>f1'])
  })

  it('keeps the closing time of entries already closed', async () => {
    entry('f1', 'm1')!.closedAt = EARLIER

    await closeEntry(holder.prisma, 'f1', 'm1')
    await closePair(holder.prisma, 'f1', 'm1')

    expect(entry('f1', 'm1')!.closedAt).toBe(EARLIER)
    expect(entry('m1', 'f1')!.closedAt).toBeInstanceOf(Date)
  })

  it('disablePair makes both entries of the pair ineligible and no others', async () => {
    await disablePair(holder.prisma, 'f1', 'm1')
    expect(changed((e) => !e.isEligible)).toEqual(['f1>m1', 'm1>f1'])
    expect(changed((e) => e.closedAt)).toEqual([])
  })
})

describe('coming back after a pass', () => {
  const ALICE = 'f1'
  const BOB = 'm1'
  const interactions = InteractionService.getInstance()

  beforeEach(async () => {
    addProfile(ALICE)
    addProfile(BOB)
    await syncProfile(ALICE)
    entry(BOB, ALICE)!.shownAt = EARLIER
  })

  it('returns once: pass, smile, pass again, take back, smile again', async () => {
    await interactions.pass(BOB, ALICE)
    expect(entry(BOB, ALICE)!.closedAt).toBeInstanceOf(Date)

    await interactions.like(ALICE, BOB)
    expect(entry(BOB, ALICE)).toMatchObject({ closedAt: null, shownAt: null, isEligible: true })
    expect(entry(BOB, ALICE)!.reopenedAt).toBeInstanceOf(Date)
    expect(passes).toEqual([])

    // The sync agrees that she is back.
    await syncProfile(BOB)
    expect(entry(BOB, ALICE)!.closedAt).toBeNull()

    await interactions.pass(BOB, ALICE)
    await interactions.pass(ALICE, BOB)
    await interactions.like(ALICE, BOB)
    expect(entry(BOB, ALICE)!.closedAt).toBeInstanceOf(Date)
    expect(passes).toMatchObject([{ fromId: BOB, toId: ALICE }])
  })

  it('returns for a smile sent again soon after one she took back', async () => {
    await interactions.like(ALICE, BOB)
    await interactions.pass(ALICE, BOB)
    await interactions.pass(BOB, ALICE)

    // Bob is not notified a second time, which is up to the route.
    expect(await interactions.like(ALICE, BOB)).toMatchObject({ isNewLike: true })

    expect(entry(BOB, ALICE)).toMatchObject({ closedAt: null, shownAt: null })
    expect(entry(BOB, ALICE)!.reopenedAt).toBeInstanceOf(Date)
  })

  it('does not return for a smile sent before the pass, repeated or made named', async () => {
    await interactions.like(ALICE, BOB)
    await interactions.pass(BOB, ALICE)
    await interactions.like(ALICE, BOB, false)

    expect(entry(BOB, ALICE)).toMatchObject({ reopenedAt: null, shownAt: EARLIER })
    expect(entry(BOB, ALICE)!.closedAt).toBeInstanceOf(Date)
    expect(passes).toMatchObject([{ fromId: BOB, toId: ALICE }])
  })

  it.each([
    [ALICE, BOB],
    [BOB, ALICE],
  ])('does not return when a conversation exists (%s, %s)', async (profileAId, profileBId) => {
    await interactions.pass(BOB, ALICE)
    conversations.push({ profileAId, profileBId, status: 'DISCARDED' })

    await interactions.like(ALICE, BOB)

    expect(entry(BOB, ALICE)!.reopenedAt).toBeNull()
    expect(entry(BOB, ALICE)!.closedAt).toBeInstanceOf(Date)
    expect(passes).toMatchObject([{ fromId: BOB, toId: ALICE }])
  })

  it('after both passed, returns only the smiler, whose own pass is replaced', async () => {
    await interactions.pass(BOB, ALICE)
    await interactions.pass(ALICE, BOB)

    await interactions.like(ALICE, BOB)

    expect(entry(BOB, ALICE)!.closedAt).toBeNull()
    expect(entry(ALICE, BOB)!.closedAt).toBeInstanceOf(Date)
    expect(entry(ALICE, BOB)!.reopenedAt).toBeNull()
    expect(passes).toEqual([])
    expect(likes).toMatchObject([{ fromId: ALICE, toId: BOB }])
  })

  it('uses up the single return when the smile comes while the pair is ineligible', async () => {
    await interactions.pass(BOB, ALICE)
    entry(BOB, ALICE)!.isEligible = false

    await interactions.like(ALICE, BOB)

    expect(entry(BOB, ALICE)).toMatchObject({ isEligible: false, closedAt: null })
    expect(entry(BOB, ALICE)!.reopenedAt).toBeInstanceOf(Date)
    expect(passes).toEqual([])
  })

  it('reopenAfterSmile reports whether it reopened, and needs a pass and an entry', async () => {
    expect(await reopenAfterSmile(holder.prisma, ALICE, BOB)).toBe(false)
    expect(entry(BOB, ALICE)).toMatchObject({ reopenedAt: null, shownAt: EARLIER })

    await interactions.pass(BOB, ALICE)
    expect(await reopenAfterSmile(holder.prisma, ALICE, BOB)).toBe(true)

    entries = []
    passes.push({ fromId: BOB, toId: ALICE })
    expect(await reopenAfterSmile(holder.prisma, ALICE, BOB)).toBe(false)
    expect(passes).toHaveLength(1)
  })
})

describe('smiles that are refused', () => {
  const ALICE = 'f1'
  const BOB = 'm1'
  const interactions = InteractionService.getInstance()
  let alice: Row
  let bob: Row

  beforeEach(async () => {
    alice = addProfile(ALICE)
    bob = addProfile(BOB)
    await syncProfile(ALICE)
  })

  /** Bob smiles at Alice; nothing may change. */
  async function expectRefused() {
    const before = structuredClone({ likes, passes, entries })

    expect(await interactions.like(BOB, ALICE)).toBeNull()

    expect({ likes, passes, entries }).toEqual(before)
  }

  it.each([
    ['the target blocked the smiler', () => block(alice, bob)],
    ['the smiler blocked the target', () => block(bob, alice)],
    ['the target switched dating off', () => (alice.isDatingActive = false)],
    ['the smiler switched dating off', () => (bob.isDatingActive = false)],
    ['the target was blocked by an admin', () => (alice.user = { isBlocked: true })],
    ['they no longer fit', () => (alice.prefGender = ['female'])],
    ['the target no longer exists', () => profiles.splice(profiles.indexOf(alice), 1)],
  ])('when %s', async (_, change) => {
    change()
    await expectRefused()
  })

  it('also after an earlier smile and pass, which stay as they are', async () => {
    likes.push({ fromId: ALICE, toId: BOB, isAnonymous: true })
    passes.push({ fromId: BOB, toId: ALICE }, { fromId: ALICE, toId: BOB })
    block(alice, bob)

    await expectRefused()
  })

  it('when the block is saved while the smile waits for the lock', async () => {
    holder.prisma.$executeRaw.mockImplementationOnce(async () => block(alice, bob))

    await expectRefused()
  })

  it('checks on the transaction, not on a second connection', async () => {
    const { profile, ...rest } = holder.prisma
    const outside = { ...rest, profile: { ...profile, findFirst: vi.fn(), findMany: vi.fn() } }
    const tx = holder.prisma
    outside.$transaction = (fn: (client: unknown) => unknown) => fn(tx)
    holder.prisma = outside

    expect(await interactions.like(BOB, ALICE)).not.toBeNull()

    expect(outside.profile.findFirst).not.toHaveBeenCalled()
    expect(outside.profile.findMany).not.toHaveBeenCalled()
  })

  it.each([
    ['the target is hidden from results', () => (alice.isHiddenFromResults = true)],
    ['the target profile is not active', () => (alice.isActive = false)],
    ['the smiler passed on them before', () => passes.push({ fromId: BOB, toId: ALICE })],
    ['they have a conversation', () => conversations.push({ profileAId: ALICE, profileBId: BOB })],
  ])('but not when %s, as the profile page offers it', async (_, change) => {
    change()

    expect(await interactions.like(BOB, ALICE)).toMatchObject({ isNewLike: true })
    expect(likes).toMatchObject([{ fromId: BOB, toId: ALICE }])
  })

  it('nor when the smile was sent before, so that a retry succeeds', async () => {
    await interactions.like(BOB, ALICE)

    expect(await interactions.like(BOB, ALICE)).toMatchObject({ isNewLike: false })
  })
})
