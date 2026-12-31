import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type { InboxItem, LikeResult } from '@zod/interaction/interaction.dto'
import type { ProfileSummary } from '@zod/profile/profile.dto'

const mockApi = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
}))

const mockBus = vi.hoisted(() => ({
  on: vi.fn(),
  off: vi.fn(),
  emit: vi.fn(),
}))

vi.mock('@/lib/api', () => ({
  api: mockApi,
  safeApiCall: async <T>(fn: () => Promise<T>) => fn(),
}))

vi.mock('@/lib/bus', () => ({
  bus: mockBus,
}))

import { useInteractionStore } from '../useInteractionStore'

const OTHER_ID = 'other-profile-id'
const [A, B, C] = [
  'clike0000000000000000001',
  'clike0000000000000000002',
  'clike0000000000000000003',
] as const

const profile = (id: string): ProfileSummary => ({
  id,
  publicName: id,
  profileImages: [],
  location: { country: '' },
})

const result = (isMatch: boolean): LikeResult => ({
  isMatch,
  matchId: isMatch ? A : null,
  from: profile('me'),
  to: profile(OTHER_ID),
})

const item = (
  id: string,
  { kind = 'smile', isSeen = false }: Partial<InboxItem> = {}
): InboxItem => ({
  id,
  kind,
  profile: kind === 'match' ? profile(`p-${id}`) : null,
  isSeen,
})

const inbox = (...items: InboxItem[]) => ({ data: { success: true, items } })
const context = { data: { success: true, context: {} } }

/** Answers context requests, and inbox requests with the given answers in turn. */
function serve(...answers: unknown[]) {
  mockApi.get.mockImplementation(async (url: string) =>
    url.startsWith('/interactions/context/') ? context : answers.shift()
  )
}

const inboxFetches = () =>
  mockApi.get.mock.calls.filter(([url]) => url === '/interactions/inbox').length

beforeEach(() => {
  vi.resetAllMocks()
  setActivePinia(createPinia())
})

afterEach(() => {
  vi.useRealTimers()
})

describe('useInteractionStore.sendLike', () => {
  it('without a match, updates the context and leaves the inbox alone', async () => {
    mockApi.post.mockResolvedValue({ data: { success: true, ...result(false) } })
    serve()
    const store = useInteractionStore()

    expect(await store.sendLike(OTHER_ID, false)).toMatchObject({
      success: true,
      data: result(false),
    })

    expect(inboxFetches()).toBe(0)
    expect(store.contextByProfileId[OTHER_ID]).toBeDefined()
  })

  it('on a match, shows the inbox as the server now lists it', async () => {
    const match = item(A, { kind: 'match', isSeen: true })
    mockApi.post.mockResolvedValue({ data: { success: true, ...result(true) } })
    serve(inbox(match))
    const store = useInteractionStore()
    store.items = [item(A)]

    await store.sendLike(OTHER_ID, false)

    expect(store.items).toEqual([match])
  })

  it('still reports the match when the refetch fails', async () => {
    mockApi.post.mockResolvedValue({ data: { success: true, ...result(true) } })
    mockApi.get.mockRejectedValue(new Error('429'))

    expect(await useInteractionStore().sendLike(OTHER_ID, false)).toMatchObject({
      success: true,
      data: result(true),
    })
  })
})

describe('useInteractionStore actions that leave the inbox as it is', () => {
  it.each(['passProfile', 'updateLike'] as const)('%s only updates the context', async (action) => {
    mockApi.post.mockResolvedValue({ data: { success: true } })
    mockApi.patch.mockResolvedValue({ data: { success: true } })
    serve()
    const store = useInteractionStore()

    expect((await store[action](OTHER_ID, true)).success).toBe(true)

    expect(inboxFetches()).toBe(0)
    expect(store.contextByProfileId[OTHER_ID]).toBeDefined()
  })
})

describe('useInteractionStore.passProfile', () => {
  // The other person may have smiled back since the context was loaded
  it.each(['smiled', 'match'] as const)(
    'refetches the inbox after taking back a smile (%s)',
    async (stage) => {
      mockApi.post.mockResolvedValue({ data: { success: true } })
      serve(inbox())
      const store = useInteractionStore()
      store.items = [item(A, { kind: 'match' })]
      store.contextByProfileId[OTHER_ID] = { stage } as any

      await store.passProfile(OTHER_ID)

      expect(store.items).toEqual([])
    }
  )
})

describe('useInteractionStore.markInboxSeen with an id', () => {
  it('reports only that item', async () => {
    mockApi.post.mockResolvedValue({ data: { success: true } })
    const others = [item(B, { kind: 'match' }), item(C)]
    serve(inbox(item(A, { kind: 'match', isSeen: true }), ...others))
    const store = useInteractionStore()
    store.items = [item(A, { kind: 'match' }), ...others]

    await store.markInboxSeen([A])

    expect(mockApi.post).toHaveBeenCalledExactlyOnceWith('/interactions/inbox/seen', { ids: [A] })
    expect(store.items.map((i) => i.isSeen)).toEqual([true, false, false])
  })

  it('reports a match the list has not caught up with', async () => {
    mockApi.post.mockResolvedValue({ data: { success: true } })
    serve(inbox(item(A, { kind: 'match', isSeen: true })))
    const store = useInteractionStore()

    await store.markInboxSeen([A])

    expect(mockApi.post).toHaveBeenCalledExactlyOnceWith('/interactions/inbox/seen', { ids: [A] })
    expect(store.items.map((i) => i.isSeen)).toEqual([true])
  })
})

describe('useInteractionStore.fetchInbox', () => {
  it('tries again a minute after the server refused', async () => {
    vi.useFakeTimers()
    mockApi.get.mockRejectedValueOnce(new Error('429')).mockResolvedValueOnce(inbox(item(A)))
    const store = useInteractionStore()

    expect((await store.fetchInbox()).success).toBe(false)
    await vi.advanceTimersByTimeAsync(60_000)

    expect(store.items.map((i) => i.id)).toEqual([A])
  })

  it.each([
    ['a later fetch succeeded', (s: ReturnType<typeof useInteractionStore>) => s.fetchInbox(), 2],
    ['the user logged out', (s: ReturnType<typeof useInteractionStore>) => s.teardown(), 1],
  ])('does not try again once %s', async (_case, act, fetches) => {
    vi.useFakeTimers()
    mockApi.get.mockRejectedValueOnce(new Error('429')).mockResolvedValue(inbox())
    const store = useInteractionStore()

    await store.fetchInbox()
    await act(store)
    await vi.advanceTimersByTimeAsync(120_000)

    expect(inboxFetches()).toBe(fetches)
  })
})

describe('useInteractionStore.hideInboxItem', () => {
  it('hides the smile on the server, then shows what it lists', async () => {
    mockApi.patch.mockResolvedValue({ data: { success: true } })
    serve(inbox(item(B), item(C)))
    const store = useInteractionStore()
    store.items = [item(A), item(B)]

    expect((await store.hideInboxItem(A)).success).toBe(true)

    expect(mockApi.patch).toHaveBeenCalledWith(`/interactions/inbox/${A}/hide`)
    expect(store.items.map((i) => i.id)).toEqual([B, C])
  })

  it('removes the hidden smile even when the refetch fails', async () => {
    mockApi.patch.mockResolvedValue({ data: { success: true } })
    mockApi.get.mockRejectedValue(new Error('429'))
    const store = useInteractionStore()
    store.items = [item(A), item(B)]

    expect((await store.hideInboxItem(A)).success).toBe(true)

    expect(store.items.map((i) => i.id)).toEqual([B])
  })

  it('keeps the list when the server refuses', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockApi.patch.mockRejectedValue(new Error('404'))
    const store = useInteractionStore()
    store.items = [item(A)]

    expect((await store.hideInboxItem(A)).success).toBe(false)

    expect(store.items).toHaveLength(1)
    expect(mockApi.get).not.toHaveBeenCalled()
  })

  it('a slower, older answer does not restore a smile hidden since (two quick hides)', async () => {
    let answerStale!: (v: unknown) => void
    mockApi.patch.mockResolvedValue({ data: { success: true } })
    mockApi.get
      // After hiding A: taken before B was hidden, answers last.
      .mockReturnValueOnce(new Promise((r) => (answerStale = r)))
      // After hiding B: current, answers first.
      .mockResolvedValueOnce(inbox(item(C)))
    const store = useInteractionStore()
    store.items = [item(A), item(B), item(C)]

    const hideA = store.hideInboxItem(A)
    await vi.waitFor(() => expect(mockApi.get).toHaveBeenCalledTimes(1))
    await store.hideInboxItem(B)
    answerStale(inbox(item(B), item(C)))
    await hideA

    expect(store.items.map((i) => i.id)).toEqual([C])
  })
})

describe('useInteractionStore.markInboxSeen', () => {
  it('reports only unseen items it lists, so one that arrives meanwhile stays unseen', async () => {
    mockApi.post.mockResolvedValue({ data: { success: true } })
    serve(inbox(item(C), item(B, { isSeen: true }), item(A, { isSeen: true })))
    const store = useInteractionStore()
    store.items = [item(B), item(A, { isSeen: true })]

    expect((await store.markInboxSeen()).success).toBe(true)

    expect(mockApi.post).toHaveBeenCalledExactlyOnceWith('/interactions/inbox/seen', { ids: [B] })
    expect(store.items.map((i) => i.isSeen)).toEqual([false, true, true])
  })

  it('shows the reported items as seen even when the refetch fails', async () => {
    mockApi.post.mockResolvedValue({ data: { success: true } })
    mockApi.get.mockRejectedValue(new Error('429'))
    const store = useInteractionStore()
    store.items = [item(A), item(B)]

    await store.markInboxSeen()

    expect(store.items.every((i) => i.isSeen)).toBe(true)
  })

  it('does nothing when every item was seen', async () => {
    const store = useInteractionStore()
    store.items = [item(A, { isSeen: true })]

    expect((await store.markInboxSeen()).success).toBe(true)

    expect(mockApi.post).not.toHaveBeenCalled()
    expect(mockApi.get).not.toHaveBeenCalled()
  })

  it('keeps items unseen and does not refetch when reporting fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockApi.post.mockRejectedValue(new Error('offline'))
    const store = useInteractionStore()
    store.items = [item(A)]

    expect((await store.markInboxSeen()).success).toBe(false)

    expect(store.items[0]!.isSeen).toBe(false)
    expect(mockApi.get).not.toHaveBeenCalled()
  })
})

describe('useInteractionStore lifecycle', () => {
  it('ignores an answer that arrives after logout', async () => {
    let answer!: (v: unknown) => void
    mockApi.get.mockReturnValueOnce(new Promise((r) => (answer = r)))
    const store = useInteractionStore()

    const loading = store.fetchInbox()
    store.teardown()
    answer(inbox(item(A)))
    await loading

    expect(store.items).toEqual([])
    expect(store.initialized).toBe(false)
  })

  const handler = (event: string) => mockBus.on.mock.calls.find(([name]) => name === event)![1]

  it('refetches when the viewer blocks someone, who may be listed', async () => {
    serve(inbox(item(A)), inbox())
    const store = useInteractionStore()
    await store.initialize()

    handler('profile:blocked')({ profileId: OTHER_ID })

    await vi.waitFor(() => expect(store.items).toEqual([]))
  })

  it.each([
    ['message:sent', { recipientId: `p-${A}` }],
    ['ws:new_message', { senderId: `p-${A}` }],
  ])('refetches on %s with a listed match, which the server then drops', async (event, payload) => {
    serve(inbox(item(A, { kind: 'match' })), inbox())
    const store = useInteractionStore()
    await store.initialize()

    handler(event)(payload)

    await vi.waitFor(() => expect(store.items).toEqual([]))
  })

  it.each([
    ['message:sent', { recipientId: OTHER_ID }],
    ['ws:new_message', { senderId: OTHER_ID }],
  ])('leaves the inbox alone on %s with anyone else', async (event, payload) => {
    serve(inbox(item(A, { kind: 'match' })))
    await useInteractionStore().initialize()

    handler(event)(payload)

    expect(inboxFetches()).toBe(1)
  })

  it('refetches when the socket connects, as events may have been missed', async () => {
    serve(inbox(), inbox(item(A)))
    const store = useInteractionStore()
    await store.initialize()

    handler('ws:connected')()

    await vi.waitFor(() => expect(store.items.map((i) => i.id)).toEqual([A]))
  })

  it('updates the loaded context of someone who smiles back, and loads no other', async () => {
    serve(inbox(), inbox(), inbox())
    const store = useInteractionStore()
    await store.initialize()
    store.contextByProfileId[OTHER_ID] = { stage: 'smiled' } as any

    handler('ws:new_match')({ profile: profile(OTHER_ID) })
    handler('ws:new_match')({ profile: profile('not-loaded') })

    await vi.waitFor(() => expect(store.contextByProfileId[OTHER_ID]?.stage).not.toBe('smiled'))
    expect(mockApi.get).not.toHaveBeenCalledWith('/interactions/context/not-loaded')
  })

  it('refetches at once when a match is announced', async () => {
    serve(inbox(), inbox(item(A, { kind: 'match' })))
    const store = useInteractionStore()
    await store.initialize()

    handler('ws:new_match')({ profile: profile(OTHER_ID) })

    await vi.waitFor(() => expect(store.items.map((i) => i.kind)).toEqual(['match']))
  })

  it.each(['ws:new_like', 'ws:update_like'])(
    'refetches once after a burst of %s',
    async (event) => {
      vi.useFakeTimers()
      serve(inbox(), inbox())
      await useInteractionStore().initialize()

      handler(event)()
      await vi.advanceTimersByTimeAsync(1500)
      handler(event)()
      await vi.advanceTimersByTimeAsync(1999)
      expect(inboxFetches()).toBe(1)

      await vi.advanceTimersByTimeAsync(1)
      expect(inboxFetches()).toBe(2)
    }
  )
})
