import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createMockPrisma } from '../../test-utils/prisma'

const { holder, mockGetProfilesPublicByIds } = vi.hoisted(() => ({
  holder: { prisma: null as any },
  mockGetProfilesPublicByIds: vi.fn(),
}))

vi.mock('@/lib/prisma', () => ({
  get prisma() {
    return holder.prisma
  },
}))
vi.mock('@/services/profile.service', () => ({
  ProfileService: { getInstance: () => ({ getProfilesPublicByIds: mockGetProfilesPublicByIds }) },
}))
vi.mock('@/services/image.service', () => ({
  ImageService: {
    getInstance: () => ({
      getImageUrls: ({ storagePath }: { storagePath: string }) => [
        { size: 'full', url: storagePath },
      ],
    }),
  },
}))

import { getQueue, hasNew, markShown } from '@/services/matchQueue.service'

type Row = Record<string, any>

const VIEWER = 'cviewer000'
const id = (name: string) => `c${name}000000`

let entries: Row[]
let likes: Row[]
let profiles: Row[]
let viewer: Row

/** The candidate as related to an entry: someone who may be offered. */
const member = (overrides: Row = {}): Row => ({
  isActive: true,
  isOnboarded: true,
  isHiddenFromResults: false,
  user: { isBlocked: false },
  lat: 47,
  lon: 19,
  activitySummary: { segment: 'frequent' },
  ...overrides,
})

/** An offered candidate, `degrees` of latitude (about 111 km each) from the viewer. */
function offer(name: string, degrees: number, overrides: Row = {}) {
  const candidateId = id(name)
  entries.push({
    viewerId: VIEWER,
    candidateId,
    isEligible: true,
    closedAt: null,
    shownAt: null,
    candidate: member({ lat: 47 + degrees }),
    ...overrides,
  })
  profiles.push({
    id: candidateId,
    publicName: name,
    languages: ['hu'],
    birthday: new Date('1990-01-01'),
    gender: 'female',
    pronouns: null,
    relationship: null,
    hasKids: 'no',
    isDatingActive: true,
    prefAgeMin: 18,
    prefAgeMax: 99,
    prefGender: ['male'],
    prefKids: [],
    country: 'HU',
    cityName: 'Szeged',
    lat: 47 + degrees,
    lon: 19,
    localized: [{ field: 'introDating', locale: 'hu', value: `Szia, ${name}` }],
    tags: [],
    profileImages: [
      {
        isRestricted: true,
        image: {
          storagePath: `${name}-restricted`,
          mimeType: 'image/webp',
          altText: '',
          position: 0,
          blurhash: null,
        },
      },
    ],
  })
  return candidateId
}

const smile = (fromId: string, isAnonymous: boolean) =>
  likes.push({ fromId, toId: VIEWER, kind: 'SMILE', isAnonymous })

/** Equality, `in` and related rows, all that these queries filter by. */
const matches = (row: Row, where: Row): boolean =>
  Object.entries(where).every(([key, cond]) => {
    if (cond === null || typeof cond !== 'object') return row[key] === cond
    return 'in' in cond ? cond.in.includes(row[key]) : matches(row[key], cond)
  })

const queueIds = async () => (await getQueue(VIEWER, 'hu')).map((item) => item.profile.id)

beforeEach(() => {
  vi.clearAllMocks()
  entries = []
  likes = []
  profiles = []
  viewer = {
    id: VIEWER,
    isDatingActive: true,
    birthday: new Date('1990-01-01'),
    gender: 'male',
    hasKids: 'no',
    prefAgeMin: 18,
    prefAgeMax: 99,
    prefGender: ['female'],
    prefKids: [],
    lat: 47,
    lon: 19,
  }
  const prisma = createMockPrisma()
  prisma.profile.findUniqueOrThrow.mockImplementation(async () => viewer)
  prisma.profile.findMany.mockImplementation(async ({ where }: Row) =>
    [viewer, ...profiles].filter((p) => matches(p, where))
  )
  prisma.matchQueueEntry.findMany.mockImplementation(async ({ where }: Row) =>
    entries.filter((e) => matches(e, where))
  )
  prisma.matchQueueEntry.findFirst.mockImplementation(
    async ({ where }: Row) => entries.find((e) => matches(e, where)) ?? null
  )
  prisma.matchQueueEntry.updateMany.mockImplementation(async ({ where, data }: Row) => {
    entries.filter((e) => matches(e, where)).forEach((e) => Object.assign(e, data))
  })
  prisma.reaction.findMany.mockImplementation(async ({ where }: Row) =>
    likes.filter((l) => matches(l, where))
  )
  holder.prisma = prisma
  // In id order, not in the order asked for, as the database may return them.
  mockGetProfilesPublicByIds.mockImplementation(async (ids: string[]) =>
    profiles.filter((p) => ids.includes(p.id)).sort((a, b) => a.id.localeCompare(b.id))
  )
})

const GONE: [string, Row][] = [
  ['hidden from results', { isHiddenFromResults: true }],
  ['no longer active', { isActive: false }],
  ['no longer onboarded', { isOnboarded: false }],
  ['blocked by an admin', { user: { isBlocked: true } }],
]

describe('getQueue', () => {
  it('returns only eligible, open entries of the viewer, best first', async () => {
    const far = offer('afar', 2)
    const near = offer('near', 0.1)
    offer('ineligible', 0, { isEligible: false })
    offer('closed', 0, { closedAt: new Date() })
    offer('foreign', 0, { viewerId: 'csomeoneelse' })

    expect(await queueIds()).toEqual([near, far])
  })

  it('is true for a named smile and false for an anonymous one or none', async () => {
    const named = offer('named', 0.1)
    const anonymous = offer('anonymous', 0.2)
    const none = offer('none', 0.3)
    smile(named, false)
    smile(anonymous, true)

    const items = await getQueue(VIEWER, 'hu')

    expect(items.map((i) => [i.profile.id, i.smiledAtMe])).toEqual([
      [named, true],
      [anonymous, false],
      [none, false],
    ])
  })

  it('answers exactly the same with and without an anonymous smile', async () => {
    offer('first', 0.1)
    const smiler = offer('smiler', 0.2)
    offer('third', 0.3)
    const before = JSON.stringify(await getQueue(VIEWER, 'hu'))

    smile(smiler, true)

    expect(JSON.stringify(await getQueue(VIEWER, 'hu'))).toBe(before)
  })

  it('exposes only the public dating profile and the flag', async () => {
    offer('near', 0.1)

    const [item] = await getQueue(VIEWER, 'hu')

    expect(Object.keys(item!).sort()).toEqual(['profile', 'smiledAtMe'])
    expect(item!.profile).toMatchObject({ isDatingActive: true, introDating: 'Szia, near' })
    expect(JSON.stringify(item)).not.toMatch(/distance|segment|score|activity/i)
  })

  it('includes restricted photos', async () => {
    const near = offer('near', 0.1)

    const [item] = await getQueue(VIEWER, 'hu')

    expect(mockGetProfilesPublicByIds).toHaveBeenCalledWith([near], VIEWER, {
      includeRestricted: true,
    })
    expect(item!.profile.profileImages[0]!.variants[0]!.url).toBe('near-restricted')
  })

  it('leaves out anyone whose profile is not returned', async () => {
    const near = offer('near', 0.1)
    const blocker = offer('blocker', 0.2)
    profiles = profiles.filter((p) => p.id !== blocker)

    expect(await queueIds()).toEqual([near])
  })

  it('leaves out someone who has switched dating off since the last sync', async () => {
    const near = offer('near', 0.1)
    offer('datingoff', 0)
    profiles[1]!.isDatingActive = false

    expect(await queueIds()).toEqual([near])
    expect(entries.every((e) => e.isEligible && !e.closedAt)).toBe(true)
  })

  it.each(GONE)('leaves out someone who is %s since the last sync', async (_, change) => {
    const near = offer('near', 0.1)
    offer('gone', 0, { candidate: member(change) })

    expect(await queueIds()).toEqual([near])
  })

  it("leaves out someone who no longer fits the viewer's preferences", async () => {
    const near = offer('near', 0.1)
    offer('older', 0)
    profiles[1]!.birthday = new Date('1950-01-01')
    viewer.prefAgeMax = 45

    expect(await queueIds()).toEqual([near])
  })

  it('fills the 50 places with people who are still eligible, in one check', async () => {
    for (let i = 0; i < 55; i++) offer(`p${String(i).padStart(2, '0')}`, i / 100)
    for (const p of profiles.slice(0, 5)) p.isDatingActive = false

    const ids = await queueIds()

    expect(ids).toEqual(profiles.slice(5).map((p) => p.id))
    expect(holder.prisma.profile.findMany).toHaveBeenCalledTimes(1)
  })

  it('ranks everyone before keeping the best 50', async () => {
    for (let i = 0; i < 54; i++) offer(`p${String(i).padStart(2, '0')}`, 1 + i / 100)
    const nearest = offer('nearest', 0)

    const ids = await queueIds()

    expect(ids).toHaveLength(50)
    expect(ids[0]).toBe(nearest)
    expect(ids).not.toContain(id('p49'))
  })

  it('ranks by activity when the viewer or a candidate has no location', async () => {
    const located = offer('located', 0.1, {
      candidate: member({ lat: 47.1, activitySummary: { segment: 'dormant' } }),
    })
    // Without a summary the segment is "new".
    const unlocated = offer('unlocated', 0, {
      candidate: member({ lat: null, lon: null, activitySummary: null }),
    })

    expect(await queueIds()).toEqual([located, unlocated])

    viewer.lat = viewer.lon = null
    expect(await queueIds()).toEqual([unlocated, located])
  })

  it('is empty when nobody is offered', async () => {
    expect(await getQueue(VIEWER, 'hu')).toEqual([])
  })
})

describe('hasNew and markShown', () => {
  it('hasNew is true only while an offered candidate has not been shown', async () => {
    expect(await hasNew(VIEWER)).toBe(false)

    offer('closed', 0, { closedAt: new Date() })
    offer('ineligible', 0, { isEligible: false })
    offer('shown', 0, { shownAt: new Date() })
    offer('foreign', 0, { viewerId: 'csomeoneelse' })
    expect(await hasNew(VIEWER)).toBe(false)

    const fresh = offer('fresh', 0)
    expect(await hasNew(VIEWER)).toBe(true)

    await markShown(VIEWER, fresh)
    expect(await hasNew(VIEWER)).toBe(false)
  })

  it.each(GONE)('hasNew ignores someone who is %s since the last sync', async (_, change) => {
    offer('gone', 0, { candidate: member(change) })

    expect(await hasNew(VIEWER)).toBe(false)
  })

  it("markShown records the first time only, on the viewer's own entry", async () => {
    const candidate = offer('near', 0)
    const other: Row = { ...entries[0]!, viewerId: 'csomeoneelse' }
    entries.push(other)

    await markShown(VIEWER, candidate)
    const first = entries[0]!.shownAt
    expect(first).toBeInstanceOf(Date)
    await markShown(VIEWER, candidate)

    expect(entries[0]!.shownAt).toBe(first)
    expect(other.shownAt).toBeNull()
  })
})
