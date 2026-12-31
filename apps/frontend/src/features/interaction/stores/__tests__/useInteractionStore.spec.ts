import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import type {
  InteractionEdge,
  InteractionEdgePair,
  ReceivedLike,
} from '@zod/interaction/interaction.dto'
import type { ProfileSummary } from '@zod/profile/profile.dto'

const mockApi = vi.hoisted(() => ({
  get: vi.fn(),
  post: vi.fn(),
  patch: vi.fn(),
  delete: vi.fn(),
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

const SELF_ID = 'self-profile-id'
const OTHER_ID = 'other-profile-id'

function profile(id: string, publicName: string): ProfileSummary {
  return {
    id,
    publicName,
    profileImages: [],
    location: { country: '' },
  }
}

function edge(p: ProfileSummary, isMatch: boolean): InteractionEdge {
  return {
    profile: p,
    isMatch,
    isNew: true,
    isAnonymous: false,
    createdAt: '2026-01-01T00:00:00.000Z',
  }
}

function pair(isMatch: boolean): InteractionEdgePair {
  return {
    isMatch,
    from: edge(profile(SELF_ID, 'Me'), isMatch),
    to: edge(profile(OTHER_ID, 'Other'), isMatch),
  }
}

beforeEach(() => {
  setActivePinia(createPinia())
  mockApi.post.mockReset()
  mockApi.get.mockReset()
})

describe('useInteractionStore.sendLike', () => {
  it('on a non-match, pushes the TARGET into sent (not the initiator)', async () => {
    mockApi.post.mockResolvedValueOnce({ data: { success: true, pair: pair(false) } })
    const store = useInteractionStore()

    const res = await store.sendLike(OTHER_ID, false)

    expect(res.success).toBe(true)
    expect(store.sent).toHaveLength(1)
    expect(store.sent[0]?.profile.id).toBe(OTHER_ID)
    expect(store.matches).toHaveLength(0)
  })

  it('on a match, pushes the TARGET into matches (not the initiator)', async () => {
    mockApi.post.mockResolvedValueOnce({ data: { success: true, pair: pair(true) } })
    const store = useInteractionStore()

    const res = await store.sendLike(OTHER_ID, false)

    expect(res.success).toBe(true)
    expect(store.matches).toHaveLength(1)
    expect(store.matches[0]?.profile.id).toBe(OTHER_ID)
    expect(store.matches[0]?.isMatch).toBe(true)
    expect(store.sent).toHaveLength(0)
  })

  it.each([0, 1])('on a match, takes the new match count from the server (%i)', async (count) => {
    mockApi.post.mockResolvedValueOnce({ data: { success: true, pair: pair(true) } })
    mockApi.get.mockResolvedValueOnce({
      data: {
        success: true,
        stats: { sent: [], matches: [pair(true).to], receivedLikes: [], newMatchesCount: count },
      },
    })
    const store = useInteractionStore()

    await store.sendLike(OTHER_ID, false)

    expect(mockApi.get).toHaveBeenCalledWith('/interactions')
    expect(store.newMatchesCount).toBe(count)
    expect(store.matches).toHaveLength(1)
  })

  it('on a match, removes the now-mutual entry from receivedLikes', async () => {
    const stalePending: ReceivedLike = {
      id: 'clike0000000000000000001',
      profile: profile(OTHER_ID, 'Other'),
      isMatch: false,
      isNew: true,
      isSeen: false,
      isAnonymous: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    }
    const unrelatedPending: ReceivedLike = {
      id: 'clike0000000000000000002',
      profile: profile('someone-else', 'Stranger'),
      isMatch: false,
      isNew: true,
      isSeen: false,
      isAnonymous: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    }
    mockApi.post.mockResolvedValueOnce({ data: { success: true, pair: pair(true) } })
    const store = useInteractionStore()
    store.receivedLikes = [stalePending, unrelatedPending]

    await store.sendLike(OTHER_ID, false)

    expect(store.receivedLikes).toHaveLength(1)
    expect(store.receivedLikes[0]?.profile?.id).toBe('someone-else')
  })

  it('on a non-match, leaves receivedLikes untouched', async () => {
    const pending: ReceivedLike = {
      id: 'clike0000000000000000003',
      profile: profile(OTHER_ID, 'Other'),
      isMatch: false,
      isNew: true,
      isSeen: false,
      isAnonymous: false,
      createdAt: '2026-01-01T00:00:00.000Z',
    }
    mockApi.post.mockResolvedValueOnce({ data: { success: true, pair: pair(false) } })
    const store = useInteractionStore()
    store.receivedLikes = [pending]

    await store.sendLike(OTHER_ID, false)

    expect(store.receivedLikes).toHaveLength(1)
  })
})

function received(id: string): ReceivedLike {
  return {
    id,
    profile: null,
    isMatch: false,
    isNew: true,
    isSeen: false,
    isAnonymous: true,
    createdAt: '2026-01-01T00:00:00.000Z',
  }
}

describe('useInteractionStore.hideReceivedLike', () => {
  beforeEach(() => vi.clearAllMocks())

  it('hides the like on the server, then refetches the list', async () => {
    const kept = received('clike0000000000000000002')
    const next = received('clike0000000000000000003')
    mockApi.patch.mockResolvedValueOnce({ data: { success: true } })
    mockApi.get.mockResolvedValueOnce({
      data: {
        success: true,
        stats: { sent: [], matches: [], receivedLikes: [kept, next], newMatchesCount: 0 },
      },
    })
    const store = useInteractionStore()
    store.receivedLikes = [received('clike0000000000000000001'), kept]

    const res = await store.hideReceivedLike('clike0000000000000000001')

    expect(res.success).toBe(true)
    expect(mockApi.patch).toHaveBeenCalledWith(
      '/interactions/received/clike0000000000000000001/hide'
    )
    expect(store.receivedLikes.map((l) => l.id)).toEqual([kept.id, next.id])
  })

  it('keeps the list when the server refuses', async () => {
    mockApi.patch.mockRejectedValueOnce(new Error('404'))
    const store = useInteractionStore()
    store.receivedLikes = [received('clike0000000000000000001')]

    const res = await store.hideReceivedLike('clike0000000000000000001')

    expect(res.success).toBe(false)
    expect(store.receivedLikes).toHaveLength(1)
    expect(mockApi.get).not.toHaveBeenCalled()
  })

  it('a slower, older refresh does not restore a like hidden since (two quick hides)', async () => {
    const [a, b, c] = [
      received('clike0000000000000000001'),
      received('clike0000000000000000002'),
      received('clike0000000000000000003'),
    ]
    const stats = (receivedLikes: ReceivedLike[]) => ({
      data: { success: true, stats: { sent: [], matches: [], receivedLikes, newMatchesCount: 0 } },
    })
    let resolveStaleRefresh!: (v: unknown) => void
    mockApi.patch.mockResolvedValue({ data: { success: true } })
    mockApi.get
      // Refresh after hiding A: snapshot taken before B was hidden, answers last.
      .mockReturnValueOnce(new Promise((r) => (resolveStaleRefresh = r)))
      // Refresh after hiding B: current, answers first.
      .mockResolvedValueOnce(stats([c]))
    const store = useInteractionStore()
    store.receivedLikes = [a, b, c]

    const hideA = store.hideReceivedLike(a.id)
    await vi.waitFor(() => expect(mockApi.get).toHaveBeenCalledTimes(1))
    await store.hideReceivedLike(b.id)
    resolveStaleRefresh(stats([b, c]))
    await hideA

    expect(store.receivedLikes.map((l) => l.id)).toEqual([c.id])
    expect(store.loading).toBe(false)
  })
})

describe('useInteractionStore.markReceivedLikesSeen', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    setActivePinia(createPinia())
  })

  const seen = (id: string): ReceivedLike => ({ ...received(id), isSeen: true })
  const stats = (receivedLikes: ReceivedLike[]) => ({
    data: { success: true, stats: { sent: [], matches: [], receivedLikes, newMatchesCount: 0 } },
  })
  const [A, B, C] = [
    'clike0000000000000000001',
    'clike0000000000000000002',
    'clike0000000000000000003',
  ] as const

  it('reports only the listed unseen likes, so one that arrived since stays unseen', async () => {
    mockApi.post.mockResolvedValue({ data: { success: true } })
    mockApi.get.mockResolvedValue(stats([received(C), seen(B), seen(A)]))
    const store = useInteractionStore()
    store.receivedLikes = [received(B), seen(A)]

    expect((await store.markReceivedLikesSeen()).success).toBe(true)

    expect(mockApi.post).toHaveBeenCalledExactlyOnceWith('/interactions/received/seen', {
      likeIds: [B],
    })
    expect(store.receivedLikes.map((l) => l.isSeen)).toEqual([false, true, true])
  })

  it('does nothing when every listed like was seen', async () => {
    const store = useInteractionStore()
    store.receivedLikes = [seen(A)]

    expect((await store.markReceivedLikesSeen()).success).toBe(true)

    expect(mockApi.post).not.toHaveBeenCalled()
    expect(mockApi.get).not.toHaveBeenCalled()
  })

  it('a slower refresh from before the marking does not show the like as unseen', async () => {
    let resolveStaleRefresh!: (v: unknown) => void
    mockApi.post.mockResolvedValue({ data: { success: true } })
    mockApi.get
      .mockReturnValueOnce(new Promise((r) => (resolveStaleRefresh = r)))
      .mockResolvedValueOnce(stats([seen(A)]))
    const store = useInteractionStore()
    store.receivedLikes = [received(A)]

    const staleRefresh = store.fetchInteractions()
    await store.markReceivedLikesSeen()
    resolveStaleRefresh(stats([received(A)]))
    await staleRefresh

    expect(store.receivedLikes[0]?.isSeen).toBe(true)
  })

  it('returns an error when the call fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockApi.post.mockRejectedValue(new Error('offline'))
    const store = useInteractionStore()
    store.receivedLikes = [received('clike0000000000000000001')]

    expect((await store.markReceivedLikesSeen()).success).toBe(false)
    expect(store.receivedLikes[0]?.isSeen).toBe(false)
  })
})

describe('useInteractionStore.markMatchesSeen', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    setActivePinia(createPinia())
  })

  const match = edge(profile(OTHER_ID, 'Other'), true)
  const stats = (matches: InteractionEdge[], newMatchesCount: number) => ({
    data: { success: true, stats: { sent: [], matches, receivedLikes: [], newMatchesCount } },
  })

  it('reports the listed matches, then clears the count and keeps them listed', async () => {
    mockApi.post.mockResolvedValue({ data: { success: true } })
    mockApi.get.mockResolvedValue(stats([match], 0))
    const store = useInteractionStore()
    store.matches = [match]
    store.newMatchesCount = 1

    expect((await store.markMatchesSeen()).success).toBe(true)

    expect(mockApi.post).toHaveBeenCalledExactlyOnceWith('/interactions/matches/seen', {
      profileIds: [OTHER_ID],
    })
    expect(store.newMatchesCount).toBe(0)
    expect(store.matches).toHaveLength(1)
  })

  it('does nothing when no match is new', async () => {
    const store = useInteractionStore()
    store.matches = [match]

    expect((await store.markMatchesSeen()).success).toBe(true)

    expect(mockApi.post).not.toHaveBeenCalled()
    expect(mockApi.get).not.toHaveBeenCalled()
  })

  it('clears only the reported matches when the refetch fails, and returns its error', async () => {
    mockApi.get.mockRejectedValue(new Error('429'))
    const store = useInteractionStore()
    store.matches = [match]
    store.newMatchesCount = 1
    mockApi.post.mockImplementation(async () => {
      store.onNewMatch(edge(profile('late', 'Late'), true)) // arrives meanwhile
      return { data: { success: true } }
    })

    expect((await store.markMatchesSeen()).success).toBe(false)
    expect(store.newMatchesCount).toBe(1)
  })

  it('keeps the count when the call fails', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    mockApi.post.mockRejectedValue(new Error('offline'))
    const store = useInteractionStore()
    store.matches = [match]
    store.newMatchesCount = 1

    expect((await store.markMatchesSeen()).success).toBe(false)
    expect(store.newMatchesCount).toBe(1)
  })
})
