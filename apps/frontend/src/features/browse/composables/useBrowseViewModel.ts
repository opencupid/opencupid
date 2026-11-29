import { computed, markRaw, ref, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useTimeoutFn } from '@vueuse/core'
import type { ContentKind } from '@zod/userContent/userContent.dto'
import type { MapCluster, MapPoi, BoundsWithZoom } from '@/features/map/types/map.types'
import { useFindProfileStore } from '@/features/browse/stores/findProfileStore'
import { useOwnerProfileStore } from '@/features/myprofile/stores/ownerProfileStore'
import { useUserContentStore } from '@/features/userContent/stores/userContentStore'

const VIEWPORT_FETCH_DEBOUNCE_MS = 500

/**
 * View-model for the browse map. Map POIs derive from findProfileStore
 * cluster features. A single bounds event triggers parallel fetches:
 * cluster features for map markers and userContentStore.feedItems for
 * the NearbyFeatures strip (BrowseProfiles consumes feedItems directly
 * from the store, not via this view-model).
 */
export function useBrowseViewModel() {
  const findProfileStore = useFindProfileStore()
  const ownerStore = useOwnerProfileStore()
  const contentStore = useUserContentStore()
  const { clusterFeatures, availableTags, isLoading, selectedLayers } =
    storeToRefs(findProfileStore)

  const viewerProfile = computed(() => ownerStore.profile)

  /**
   * `selectedLayers` narrowed to the kinds UserContent can hold — 'profile'
   * is a map layer with no content rows behind it.
   */
  const contentKinds = computed(() =>
    selectedLayers.value.filter((k): k is ContentKind => k !== 'profile')
  )

  // ── DTO → map-layer mapping ─────────────────────────────────────
  // The map layer renders cluster-service DTOs directly: MapPoi is
  // PointFeature, MapCluster is ClusterFeature. No projection.
  //
  // Memoise output objects by id. Per-session contract: map data —
  // POIs and clusters alike — is treated as immutable for the lifetime
  // of an id. First sighting wins; later batches with the same id
  // return the cached reference unchanged. Clusters satisfy this by
  // construction: cluster_id is supercluster's per-index identifier,
  // and the supercluster index is keyed in the backend by (profile,
  // tagIds), so within a session the (id → fields) mapping is a
  // function — different filters produce entirely different ids, not
  // same ids with different counts. Every entry is markRaw'd to skip
  // Vue's deep-proxy traversal.
  const clusterCache = new Map<number, MapCluster>()
  const profileCache = new Map<string, MapPoi>()
  const postCache = new Map<string, MapPoi>()
  const eventCache = new Map<string, MapPoi>()
  const communityCache = new Map<string, MapPoi>()

  function memoBy<K, V extends object>(cache: Map<K, V>, key: K, value: V): V {
    const cached = cache.get(key)
    if (cached) return cached
    const next = markRaw(value)
    cache.set(key, next)
    return next
  }

  const clusters = computed<MapCluster[]>(() => {
    const live = new Set<number>()
    const out: MapCluster[] = []
    for (const f of clusterFeatures.value) {
      if (f.type !== 'cluster') continue
      live.add(f.id)
      out.push(memoBy(clusterCache, f.id, f))
    }
    for (const id of clusterCache.keys()) if (!live.has(id)) clusterCache.delete(id)
    return out
  })

  const profilePois = computed<MapPoi[]>(() => {
    const live = new Set<string>()
    const out: MapPoi[] = []
    for (const f of clusterFeatures.value) {
      if (f.type !== 'point' || f.kind !== 'profile') continue
      // A refetch after a dating-preference change can flip the match
      // highlight; key on it so that change reaches the map.
      const key = `${f.id}:${f.highlighted}`
      live.add(key)
      out.push(memoBy(profileCache, key, f))
    }
    for (const id of profileCache.keys()) if (!live.has(id)) profileCache.delete(id)
    return out
  })

  const postPois = computed<MapPoi[]>(() => {
    const live = new Set<string>()
    const out: MapPoi[] = []
    for (const f of clusterFeatures.value) {
      if (f.type !== 'point' || f.kind !== 'post') continue
      live.add(f.id)
      out.push(memoBy(postCache, f.id, f))
    }
    for (const id of postCache.keys()) if (!live.has(id)) postCache.delete(id)
    return out
  })

  const eventPois = computed<MapPoi[]>(() => {
    const live = new Set<string>()
    const out: MapPoi[] = []
    for (const f of clusterFeatures.value) {
      if (f.type !== 'point' || f.kind !== 'event') continue
      live.add(f.id)
      out.push(memoBy(eventCache, f.id, f))
    }
    for (const id of eventCache.keys()) if (!live.has(id)) eventCache.delete(id)
    return out
  })

  const communityPois = computed<MapPoi[]>(() => {
    const live = new Set<string>()
    const out: MapPoi[] = []
    for (const f of clusterFeatures.value) {
      if (f.type !== 'point' || f.kind !== 'community') continue
      live.add(f.id)
      out.push(memoBy(communityCache, f.id, f))
    }
    for (const id of communityCache.keys()) if (!live.has(id)) communityCache.delete(id)
    return out
  })

  const allPois = computed<MapPoi[]>(() => [
    ...profilePois.value,
    ...postPois.value,
    ...eventPois.value,
    ...communityPois.value,
  ])

  const haveResults = computed(() => clusterFeatures.value.length > 0)

  const isNoOneAround = computed(() => {
    const features = clusterFeatures.value
    if (features.length === 0) return false
    const first = features[0]
    return (
      features.length === 1 &&
      first?.type === 'point' &&
      first.kind === 'profile' &&
      first.id === viewerProfile.value?.id
    )
  })

  // ── Map selection state ────────────────────────────────────────────
  const activePoi = ref<MapPoi | null>(null)

  function onSelectionClear() {
    activePoi.value = null
  }

  // ── Bounds handler ─────────────────────────────────────────────────
  // The viewport is recorded at once, so whatever follows the map (the
  // grid, its button) is never behind it; only the fetches wait for the
  // map to stay put, so a burst of moves costs one round of requests.
  // Each move restarts the timer, and the timer is cleared with the
  // owning scope, so a map that unmounts (e.g. on logout) fetches nothing.
  const { start: scheduleViewportFetch } = useTimeoutFn(
    (bounds: BoundsWithZoom['bounds'], zoom: number) =>
      Promise.all([
        findProfileStore.fetchBounds(bounds, zoom),
        contentStore.fetchFeedInBounds(bounds, contentKinds.value),
      ]),
    VIEWPORT_FETCH_DEBOUNCE_MS,
    { immediate: false }
  )

  function onBoundsChanged({ bounds, zoom }: BoundsWithZoom) {
    findProfileStore.setViewport(bounds, zoom)
    scheduleViewportFetch(bounds, zoom)
  }

  /**
   * Layer visibility is server-side for both data sources, so a change has
   * to re-query each one. Both refetch their own last viewport — this is
   * the sole place that knows a layer change fans out to more than the map.
   */
  watch(selectedLayers, () =>
    Promise.all([
      findProfileStore.refetchBounds(),
      contentStore.refetchFeedInBounds(contentKinds.value),
    ])
  )

  const fetchPopupData = async (id: string, signal?: AbortSignal) => {
    const poi = allPois.value.find((p) => p.id === id)
    if (poi?.kind === 'post') {
      const result = await contentStore.fetchPublicPost(id, signal)
      return result.success && result.data ? result.data.post : null
    }
    if (poi?.kind === 'event') {
      const result = await contentStore.fetchPublicEvent(id, signal)
      return result.success && result.data ? result.data.event : null
    }
    if (poi?.kind === 'community') {
      const result = await contentStore.fetchPublicCommunity(id, signal)
      return result.success && result.data ? result.data.community : null
    }
    return findProfileStore.fetchProfileForPopup(id, signal)
  }

  return {
    viewerProfile,
    clusters,
    profilePois,
    postPois,
    eventPois,
    communityPois,
    allPois,
    availableTags,
    isLoading,
    haveResults,
    isNoOneAround,
    activePoi,
    onSelectionClear,
    onBoundsChanged,
    fetchPopupData,
  }
}
