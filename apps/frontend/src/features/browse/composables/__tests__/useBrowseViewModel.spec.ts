import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { effectScope, nextTick, ref } from 'vue'

const mockGet = vi.fn()

vi.mock('@/lib/api', () => ({
  api: { get: (...args: any[]) => mockGet(...args) },
  safeApiCall: (fn: () => unknown) => fn(),
}))

vi.mock('@/lib/bus', () => ({
  bus: { on: vi.fn(), emit: vi.fn() },
}))

const fetchFeedInBounds = vi.fn().mockResolvedValue({ success: true })
const refetchFeedInBounds = vi.fn().mockResolvedValue(undefined)
const feedItems = ref<any[]>([])
vi.mock('@/features/userContent/stores/userContentStore', () => ({
  useUserContentStore: () => ({ fetchFeedInBounds, refetchFeedInBounds, feedItems }),
}))

import { useBrowseViewModel } from '../useBrowseViewModel'
import { useFindProfileStore } from '@/features/browse/stores/findProfileStore'
import type { MapBounds } from '@/features/map/types/map.types'

const mockBounds: MapBounds = { south: 46.5, north: 47.5, west: 18.0, east: 19.0 }

describe('useBrowseViewModel', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    feedItems.value = []
  })

  it('derives profile POIs from cluster features', () => {
    const store = useFindProfileStore()
    store.clusterFeatures = [
      {
        type: 'point',
        kind: 'profile',
        id: 'p1',
        lat: 47.1,
        lon: 18.6,
        publicName: 'Alice',
        image: null,
        highlighted: false,
      },
      {
        type: 'cluster',
        id: 1,
        lat: 47.3,
        lon: 18.8,
        count: 5,
        expansionZoom: 8,
      },
    ]

    const vm = useBrowseViewModel()

    expect(vm.profilePois.value).toHaveLength(1)
    expect(vm.profilePois.value[0]!.kind).toBe('profile')
    expect(vm.profilePois.value[0]!.id).toBe('p1')

    expect(vm.clusters.value).toHaveLength(1)
  })

  it('passes hasPost flag from profile features to MapPoi', () => {
    const store = useFindProfileStore()
    store.clusterFeatures = [
      {
        type: 'point',
        kind: 'profile',
        id: 'p1',
        lat: 47.1,
        lon: 18.6,
        publicName: 'Alice',
        image: null,
        highlighted: false,
        hasPost: true,
      },
    ]

    const vm = useBrowseViewModel()
    expect(vm.profilePois.value[0]!.hasPost).toBe(true)
  })

  it('hands over a fresh profile POI when its match highlight changes', () => {
    const store = useFindProfileStore()
    const p1 = {
      type: 'point' as const,
      kind: 'profile' as const,
      id: 'p1',
      lat: 47.1,
      lon: 18.6,
      publicName: 'Alice',
      image: null,
      highlighted: false,
    }
    store.clusterFeatures = [p1]
    const vm = useBrowseViewModel()
    const first = vm.profilePois.value[0]

    // Same data again (a pan/zoom refetch): the memoised object is reused.
    store.clusterFeatures = [{ ...p1 }]
    expect(vm.profilePois.value[0]).toBe(first)

    // A refetch after a dating-preference change flips the highlight.
    store.clusterFeatures = [{ ...p1, highlighted: true }]
    expect(vm.profilePois.value[0]!.highlighted).toBe(true)
  })

  it('derives post POIs from cluster features', () => {
    const store = useFindProfileStore()
    store.clusterFeatures = [
      {
        type: 'point',
        kind: 'post',
        id: 'post-1',
        lat: 47.2,
        lon: 18.7,
        publicName: 'Bob',
        image: null,
        highlighted: false,
        postContent: 'Cherry harvest',
      },
    ]

    const vm = useBrowseViewModel()

    expect(vm.postPois.value).toHaveLength(1)
    expect(vm.postPois.value[0]!.kind).toBe('post')
    expect(vm.postPois.value[0]!.postContent).toBe('Cherry harvest')
    expect(vm.allPois.value).toHaveLength(1)
  })

  it('derives community POIs from cluster features and includes them in allPois', () => {
    const store = useFindProfileStore()
    store.clusterFeatures = [
      {
        type: 'point',
        kind: 'community',
        id: 'community-1',
        lat: 46.87,
        lon: 17.68,
        publicName: 'Hannah',
        image: null,
        highlighted: false,
      },
    ]

    const vm = useBrowseViewModel()

    expect(vm.communityPois.value).toHaveLength(1)
    expect(vm.communityPois.value[0]!.kind).toBe('community')
    expect(vm.communityPois.value[0]!.id).toBe('community-1')
    expect(vm.allPois.value).toHaveLength(1)
    expect(vm.allPois.value[0]!.kind).toBe('community')
  })

  it('populates tags from cluster response', async () => {
    const mockTags = [{ id: 'cltagabc000000000000001', name: 'Biokert', slug: 'biokert' }]
    mockGet.mockResolvedValue({
      data: {
        success: true,
        features: [
          {
            type: 'point',
            kind: 'post',
            id: 'post1',
            lat: 47.1,
            lon: 18.6,
            publicName: 'Author',
            image: null,
            highlighted: false,
            postContent: 'Has loc',
            postType: 'OFFER',
          },
        ],
        tags: mockTags,
      },
    })

    const store = useFindProfileStore()
    await store.findClustersForMapBounds(mockBounds, 10)

    const vm = useBrowseViewModel()
    expect(vm.availableTags.value).toHaveLength(1)
    expect(vm.availableTags.value[0]!.name).toBe('Biokert')
  })

  it('excludes cluster features from POI lists', () => {
    const store = useFindProfileStore()
    store.clusterFeatures = [
      {
        type: 'cluster',
        id: 1,
        lat: 47.5,
        lon: 19.0,
        count: 10,
        expansionZoom: 6,
      },
    ]

    const vm = useBrowseViewModel()
    expect(vm.profilePois.value).toHaveLength(0)
    expect(vm.postPois.value).toHaveLength(0)
    expect(vm.allPois.value).toHaveLength(0)
  })

  describe('onBoundsChanged', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('records the viewport at once and fetches once the map has stayed put', async () => {
      const store = useFindProfileStore()
      const fetchBoundsSpy = vi.spyOn(store, 'fetchBounds').mockResolvedValue()
      const first = { south: 47, north: 48, west: 18, east: 20 }
      const last = { south: 47.2, north: 47.6, west: 18.9, east: 19.2 }

      const { onBoundsChanged } = useBrowseViewModel()
      onBoundsChanged({ bounds: first, zoom: 10 })
      onBoundsChanged({ bounds: last, zoom: 11 })

      expect(store.lastMapBounds).toEqual(last)
      expect(store.lastMapZoom).toBe(11)
      expect(fetchBoundsSpy).not.toHaveBeenCalled()

      await vi.advanceTimersByTimeAsync(500)
      expect(fetchBoundsSpy).toHaveBeenCalledTimes(1)
      expect(fetchBoundsSpy).toHaveBeenCalledWith(last, 11)
    })

    it('fetches cluster features and bounds posts in parallel', async () => {
      const store = useFindProfileStore()
      const fetchBoundsSpy = vi.spyOn(store, 'fetchBounds').mockResolvedValue()

      const { onBoundsChanged } = useBrowseViewModel()
      onBoundsChanged({
        bounds: { south: 47, north: 48, west: 18, east: 20 },
        zoom: 7,
      })
      await vi.advanceTimersByTimeAsync(500)

      expect(fetchBoundsSpy).toHaveBeenCalledWith({ south: 47, north: 48, west: 18, east: 20 }, 7)
      expect(fetchFeedInBounds).toHaveBeenCalledWith({ south: 47, north: 48, west: 18, east: 20 }, [
        'post',
        'event',
        'community',
      ])
    })

    it('sends only the selected content kinds', async () => {
      const store = useFindProfileStore()
      vi.spyOn(store, 'fetchBounds').mockResolvedValue()
      store.selectedLayers = ['profile', 'event']

      const { onBoundsChanged } = useBrowseViewModel()
      onBoundsChanged({ bounds: mockBounds, zoom: 7 })
      await vi.advanceTimersByTimeAsync(500)

      expect(fetchFeedInBounds).toHaveBeenCalledWith(mockBounds, ['event'])
    })

    it('drops a pending fetch when its scope is disposed', async () => {
      const store = useFindProfileStore()
      const fetchBoundsSpy = vi.spyOn(store, 'fetchBounds').mockResolvedValue()

      const scope = effectScope()
      const { onBoundsChanged } = scope.run(() => useBrowseViewModel())!
      onBoundsChanged({ bounds: mockBounds, zoom: 7 })
      scope.stop()
      await vi.advanceTimersByTimeAsync(500)

      expect(fetchBoundsSpy).not.toHaveBeenCalled()
      expect(fetchFeedInBounds).not.toHaveBeenCalled()
    })
  })

  describe('selectedLayers watcher', () => {
    it('refetches both the map and the feed when layers change', async () => {
      const store = useFindProfileStore()
      const refetchBoundsSpy = vi.spyOn(store, 'refetchBounds').mockResolvedValue()

      useBrowseViewModel()
      store.selectedLayers = ['profile', 'post']
      await nextTick()

      expect(refetchBoundsSpy).toHaveBeenCalled()
      expect(refetchFeedInBounds).toHaveBeenCalledWith(['post'])
    })

    it('refetches the feed with no kinds when only profiles remain', async () => {
      const store = useFindProfileStore()
      vi.spyOn(store, 'refetchBounds').mockResolvedValue()

      useBrowseViewModel()
      store.selectedLayers = ['profile']
      await nextTick()

      expect(refetchFeedInBounds).toHaveBeenCalledWith([])
    })
  })
})
