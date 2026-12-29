import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { flushPromises } from '@vue/test-utils'
import type { MatchQueueItem } from '@zod/matchQueue/matchQueue.dto'

const mockApi = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
vi.mock('@/lib/api', () => ({
  api: mockApi,
  safeApiCall: async <T>(fn: () => Promise<T>) => fn(),
}))

import { bus } from '@/lib/bus'
import { useInteractionStore } from '@/features/interaction/stores/useInteractionStore'
import { useOwnerProfileStore } from '@/features/myprofile/stores/ownerProfileStore'
import type { OwnerProfile } from '@zod/profile/profile.dto'
import { useMatchQueueStore } from '../matchQueueStore'

const id = (name: string) => `cprofile${name}000`

const item = (name: string): MatchQueueItem => ({
  profile: {
    id: id(name),
    publicName: name,
    languages: ['hu'],
    profileImages: [],
    tags: [],
    location: { country: 'HU' },
    introSocial: '',
    introDating: '',
    isDatingActive: true,
    birthday: new Date('1990-01-01'),
    gender: 'female',
    pronouns: null,
    relationship: null,
    hasKids: 'no',
  },
  smiledAtMe: false,
})

/** A request the test answers itself. */
interface Request {
  url: string
  resolve: (data: object) => Promise<unknown>
  reject: (error?: unknown) => Promise<unknown>
}

let loads: Request[]
let statuses: Request[]
let posts: Request[]

function record(list: Request[], url: string) {
  return new Promise((resolve, reject) => {
    list.push({
      url,
      resolve: (data) => {
        resolve({ data: { success: true, ...data } })
        return flushPromises()
      },
      reject: (error = new Error('failed')) => {
        reject(error)
        return flushPromises()
      },
    })
  })
}

const answer = (request: Request | undefined, ...names: string[]) =>
  request!.resolve({ items: names.map(item) })

/** Answers the nth smile or pass with success. */
const save = (index: number) => {
  const edge = {
    profile: { id: 'x', publicName: 'x', profileImages: [], location: { country: '' } },
    isMatch: false,
    isNew: true,
    isAnonymous: true,
    createdAt: '2026-12-01T00:00:00.000Z',
  }
  return posts[index]!.resolve({ pair: { isMatch: false, from: edge, to: edge } })
}

const setDating = (isDatingActive: boolean) => {
  useOwnerProfileStore().profile = { id: 'me', isDatingActive } as OwnerProfile
}

let store: ReturnType<typeof useMatchQueueStore>
const names = () => store.items.map((i) => i.profile.publicName)
const byName = (name: string) => store.items.find((i) => i.profile.publicName === name)!

async function loadWith(...loaded: string[]) {
  const done = store.load()
  await answer(loads.at(-1), ...loaded)
  await done
}

beforeEach(() => {
  setActivePinia(createPinia())
  loads = []
  statuses = []
  posts = []
  mockApi.get.mockImplementation((url: string) => {
    if (url === '/match-queue') return record(loads, url)
    if (url === '/match-queue/status') return record(statuses, url)
    return Promise.reject(new Error(`unexpected GET ${url}`)) // interaction context
  })
  mockApi.post.mockImplementation((url: string) => record(posts, url))
  vi.spyOn(console, 'error').mockImplementation(() => {})
  setDating(true)
  store = useMatchQueueStore()
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('load', () => {
  it('fills the queue in the order received', async () => {
    const done = store.load()
    expect(store.isLoading).toBe(true)

    await answer(loads[0], 'b', 'a')

    expect((await done).success).toBe(true)
    expect(names()).toEqual(['b', 'a'])
    expect(store.isLoading).toBe(false)
    expect(store.isCaughtUp).toBe(false)
  })

  it('is caught up when nobody is offered', async () => {
    await loadWith()

    expect(store.isCaughtUp).toBe(true)
  })

  it('reports a failure and is not caught up', async () => {
    await loadWith()
    const done = store.load()
    await loads[1]!.reject()

    expect((await done).success).toBe(false)
    expect(store.isLoading).toBe(false)
    expect(store.isCaughtUp).toBe(false)
  })

  it('keeps only the answer to the latest call', async () => {
    void store.load()
    void store.load()
    await answer(loads[1], 'new')
    await answer(loads[0], 'old')

    expect(names()).toEqual(['new'])
  })

  it('reports no failure when a call that a later one replaced fails', async () => {
    const onRateLimit = vi.fn()
    bus.on('api:rate_limit', onRateLimit)
    const replaced = store.load()
    void store.load()
    await loads[0]!.reject({ isAxiosError: true, response: { status: 429 } })
    bus.off('api:rate_limit', onRateLimit)

    expect((await replaced).success).toBe(true)
    expect(onRateLimit).not.toHaveBeenCalled()
    expect(store.isLoading).toBe(true)

    await answer(loads[1], 'a')
    expect(names()).toEqual(['a'])
  })

  it('does not show cards from an earlier visit while loading', async () => {
    await loadWith('a')
    void store.load()

    expect(names()).toEqual([])
    expect(store.isLoading).toBe(true)
  })
})

describe('smile and pass', () => {
  it('smile sends an anonymous smile and removes the item at once', async () => {
    await loadWith('a', 'b')

    const done = store.smile(byName('a'))
    expect(names()).toEqual(['b'])
    expect(mockApi.post).toHaveBeenCalledWith(`/interactions/like/${id('a')}`, {
      isAnonymous: true,
    })
    await save(0)

    expect(await done).toMatchObject({ success: true, data: { isMatch: false } })
    expect(names()).toEqual(['b'])
    expect(useInteractionStore().sent).toHaveLength(1)
  })

  it('pass goes through the interaction store and removes the item at once', async () => {
    await loadWith('a', 'b')

    const done = store.pass(byName('a'))
    expect(names()).toEqual(['b'])
    await save(0)

    expect((await done).success).toBe(true)
    expect(useInteractionStore().passed).toEqual([id('a')])
    expect(loads).toHaveLength(1)
  })

  it.each(['smile', 'pass'] as const)(
    'puts the item back at the front when a %s fails, others in order',
    async (action) => {
      await loadWith('a', 'b', 'c', 'd')
      const first = store[action](byName('a'))
      void store.pass(byName('b'))

      await posts[0]!.reject()

      expect((await first).success).toBe(false)
      expect(names()).toEqual(['a', 'c', 'd'])
    }
  )

  it.each(['smile', 'pass'] as const)(
    'a %s ignores someone whose action is still being saved',
    async (action) => {
      await loadWith('a', 'b')
      const a = byName('a')
      void store.pass(a)

      expect(await store[action](a)).toEqual({ success: true, data: undefined })
      expect(posts).toHaveLength(1)

      await posts[0]!.reject()
      expect(names()).toEqual(['a', 'b'])

      void store[action](a)
      expect(posts).toHaveLength(2)
    }
  )
})

describe('a refused smile or pass', () => {
  const answered = (status: number) => ({
    isAxiosError: true,
    response: { status, data: { success: false, message: 'Profile not found' } },
  })

  it.each(['smile', 'pass'] as const)('drops the card for good (%s)', async (action) => {
    await loadWith('a', 'b')
    const done = store[action](byName('a'))
    await posts[0]!.reject(answered(404))

    expect(await done).toMatchObject({ success: false, status: 404 })
    expect(names()).toEqual(['b'])
    expect(loads).toHaveLength(1)
  })

  it.each([403, 429, 500, 503])('puts the card back when the status is %i', async (status) => {
    await loadWith('a', 'b')
    void store.smile(byName('a'))
    await posts[0]!.reject(answered(status))

    expect(names()).toEqual(['a', 'b'])
  })

  it('reloads when it was the last card', async () => {
    await loadWith('a')
    void store.smile(byName('a'))
    await posts[0]!.reject(answered(404))
    expect(loads).toHaveLength(2)

    await answer(loads[1])
    expect(store.isCaughtUp).toBe(true)
  })

  it('leaves the person out of a load that was already under way', async () => {
    await loadWith('a', 'b')
    void store.smile(byName('a'))
    void store.load()
    await posts[0]!.reject(answered(404))
    await answer(loads[1], 'a', 'b')

    expect(names()).toEqual(['b'])
  })
})

describe('running out', () => {
  it('reloads only after every pending smile and pass has settled', async () => {
    await loadWith('a', 'b')
    void store.smile(byName('a'))
    void store.pass(byName('b'))
    expect(store.isLoading).toBe(true) // waiting, neither failed nor caught up

    await save(1)
    expect(loads).toHaveLength(1)
    await save(0)
    expect(loads).toHaveLength(2)
    expect(store.isCaughtUp).toBe(false)

    await answer(loads[1])
    expect(store.isCaughtUp).toBe(true)
    expect(store.isLoading).toBe(false)
  })

  it('shows whoever the reload finds', async () => {
    await loadWith('a')
    void store.pass(byName('a'))
    await save(0)
    await answer(loads[1], 'b')

    expect(names()).toEqual(['b'])
    expect(store.isCaughtUp).toBe(false)
  })

  it('is not caught up when the reload fails', async () => {
    await loadWith('a')
    void store.pass(byName('a'))
    await save(0)
    await loads[1]!.reject()

    expect(names()).toEqual([])
    expect(store.isLoading).toBe(false)
    expect(store.isCaughtUp).toBe(false)
  })

  it('does not reload when the last smile fails', async () => {
    await loadWith('a')
    void store.smile(byName('a'))
    await posts[0]!.reject()

    expect(names()).toEqual(['a'])
    expect(loads).toHaveLength(1)
    expect(store.isLoading).toBe(false)
  })
})

describe('a load that overlaps a smile or pass', () => {
  it('leaves out someone still being saved, who returns to the front on failure', async () => {
    await loadWith('a', 'b')
    void store.smile(byName('a'))
    await loadWith('a', 'b')
    expect(names()).toEqual(['b'])

    await posts[0]!.reject()

    expect(names()).toEqual(['a', 'b'])
  })

  it('leaves out someone whose save finished while loading', async () => {
    await loadWith('a', 'b')
    void store.pass(byName('a'))
    void store.load()
    await save(0)
    await answer(loads.at(-1), 'a', 'b')

    expect(names()).toEqual(['b'])
  })

  it('shows someone once, at the front, whose save failed while loading', async () => {
    await loadWith('a', 'b')
    void store.pass(byName('b'))
    void store.load()
    await posts[0]!.reject()
    expect(names()).toEqual(['b'])

    await answer(loads[1], 'a', 'b', 'c')

    expect(names()).toEqual(['b', 'a', 'c'])
  })

  it('keeps the order on screen when several saves fail while loading', async () => {
    await loadWith('a', 'b', 'c')
    void store.pass(byName('a'))
    void store.pass(byName('b'))
    void store.load()
    await posts[0]!.reject()
    await posts[1]!.reject()
    expect(names()).toEqual(['b', 'a'])

    await answer(loads[1], 'a', 'b', 'c')

    expect(names()).toEqual(['b', 'a', 'c'])
  })

  it('keeps someone whose save failed while loading when the load fails too', async () => {
    await loadWith('a', 'b')
    void store.pass(byName('a'))
    const done = store.load()
    await posts[0]!.reject()
    await loads[1]!.reject()

    expect((await done).success).toBe(false)
    expect(names()).toEqual(['a'])
    expect(store.isLoading).toBe(false)
    expect(store.isCaughtUp).toBe(false)
  })

  it('is not caught up while a save is pending, even if the answer is empty', async () => {
    await loadWith('a')
    void store.smile(byName('a'))
    await loadWith()
    expect(store.isCaughtUp).toBe(false)

    await posts[0]!.reject()

    expect(names()).toEqual(['a'])
  })

  it('asks again when the answer holds only people saved meanwhile', async () => {
    await loadWith('a', 'b')
    void store.pass(byName('a'))
    void store.pass(byName('b'))
    void store.load()
    await posts[0]!.reject() // reported as failed, although the server did save it
    await save(1)
    expect(names()).toEqual(['a'])

    await answer(loads[1], 'b')
    expect(names()).toEqual([])
    expect(store.isLoading).toBe(true)
    expect(loads).toHaveLength(3)

    await answer(loads[2])
    expect(store.isCaughtUp).toBe(true)
    expect(store.isLoading).toBe(false)
  })

  it('offers someone again whom a later load brings back', async () => {
    await loadWith('a', 'b')
    void store.pass(byName('a'))
    await save(0)
    await loadWith('a', 'b')

    expect(names()).toEqual(['a', 'b'])
  })
})

describe('status', () => {
  it('refreshStatus stores whether someone is new', async () => {
    void store.refreshStatus()
    await statuses[0]!.resolve({ hasNew: true })

    expect(store.hasNew).toBe(true)
  })

  it('keeps the last known status when the refresh fails', async () => {
    void store.refreshStatus()
    await statuses[0]!.resolve({ hasNew: true })
    const done = store.refreshStatus()
    await statuses[1]!.reject()
    await done

    expect(store.hasNew).toBe(true)
  })

  it('asks nothing and shows nobody as new with dating off', async () => {
    void store.refreshStatus()
    await statuses[0]!.resolve({ hasNew: true })

    setDating(false)
    await store.refreshStatus()

    expect(statuses).toHaveLength(1)
    expect(store.hasNew).toBe(false)
  })

  it('asks nothing while the profile is unknown', async () => {
    useOwnerProfileStore().profile = null
    await store.refreshStatus()

    expect(statuses).toHaveLength(0)
  })

  it('ignores an answer that arrives after dating was switched off', async () => {
    void store.refreshStatus()
    setDating(false)
    await store.refreshStatus()
    await statuses[0]!.resolve({ hasNew: true })

    expect(store.hasNew).toBe(false)
  })

  // The dot must not point at someone who smiled anonymously.
  it.each(['ws:new_like', 'ws:update_like'] as const)('sends no request after %s', (event) => {
    vi.useFakeTimers()
    bus.emit(event)
    vi.advanceTimersByTime(60_000)

    expect(statuses).toHaveLength(0)
  })

  it('markShown tells the server', async () => {
    const done = store.markShown(id('a'))
    expect(mockApi.post).toHaveBeenCalledWith(`/match-queue/${id('a')}/shown`)
    await posts[0]!.resolve({})
    await done
  })
})

describe('logout', () => {
  it('clears everything', async () => {
    await loadWith('a')
    void store.refreshStatus()
    await statuses[0]!.resolve({ hasNew: true })

    bus.emit('auth:logout')

    expect(store.items).toEqual([])
    expect(store.hasNew).toBe(false)
    expect(store.isLoading).toBe(false)
    expect(store.isCaughtUp).toBe(false)
  })

  it('ignores answers that arrive afterwards', async () => {
    await loadWith('a', 'b')
    void store.smile(byName('a'))
    void store.load()
    void store.refreshStatus()

    bus.emit('auth:logout')
    await posts[0]!.reject()
    await answer(loads[1], 'b')
    await statuses[0]!.resolve({ hasNew: true })

    expect(store.items).toEqual([])
    expect(store.hasNew).toBe(false)
    expect(store.isLoading).toBe(false)
  })
})
