import { defineStore } from 'pinia'
import { CanceledError } from 'axios'
import { api, safeApiCall } from '@/lib/api'
import type { PublicProfile } from '@zod/profile/profile.dto'
import type { GetPublicProfileResponse } from '@zod/apiResponse.dto'
import type { PublicTag } from '@zod/tag/tag.dto'
import { ClusterMapResponseSchema, type MapFeature } from '@shared/zod/map/cluster.dto'
import { storeSuccess, storeError, type StoreVoidSuccess, type StoreError } from '@/store/helpers'
import { bus } from '@/lib/bus'
import { useSearchStore } from './searchStore'
import { USER_CONTENT_KINDS, type UserContentKind } from '@shared/maps'
import type { MapBounds } from '@/features/map/types/map.types'
import { boundsContain, padBounds } from '../utils/boundsUtils'

let clusterAbortController: AbortController | null = null
// The viewport the clusters were last requested for, to skip repeats.
let lastFetchedBounds: MapBounds | null = null
let lastFetchedZoom: number | null = null
let cachedClusterZoom: number | null = null
let cachedClusterTagSig = ''
let cachedClusterKindsSig = ''
const popupCache = new Map<string, PublicProfile>()
const POPUP_CACHE_MAX = 20

/**
 * Stable signature for a tag selection, used for cache keying. Sorting
 * guarantees that the same set always produces the same string regardless
 * of selection order.
 */
function tagSignature(tagIds: string[]): string {
  if (tagIds.length === 0) return ''
  return [...tagIds].sort().join(',')
}

/**
 * Serializes the tag selection for HTTP transport. Returns `undefined` when
 * empty so axios omits the `tagIds` query param entirely (keeps URLs clean
 * in dev tools and matches the backend's "empty string means no filter"
 * parser).
 */
function tagIdsParam(tagIds: string[]): string | undefined {
  return tagIds.length > 0 ? tagIds.join(',') : undefined
}

function kindsSignature(kinds: UserContentKind[]): string {
  return [...kinds].sort().join(',')
}

function kindsParam(kinds: UserContentKind[]): string {
  // Schema requires non-empty; always emit so dev-tools URLs are explicit.
  return kinds.join(',')
}

function sameViewport(
  a: MapBounds | null,
  aZoom: number | null,
  b: MapBounds,
  bZoom: number
): boolean {
  return (
    aZoom === bZoom &&
    a !== null &&
    a.south === b.south &&
    a.north === b.north &&
    a.west === b.west &&
    a.east === b.east
  )
}

function invalidateBoundsCache(): void {
  lastFetchedBounds = null
  lastFetchedZoom = null
  cachedClusterZoom = null
  cachedClusterTagSig = ''
  cachedClusterKindsSig = ''
  popupCache.clear()
}

type FindProfileStoreState = {
  clusterFeatures: MapFeature[]
  /** The area clusterFeatures covers; null while they don't match the current filters. */
  clusterBounds: MapBounds | null
  /** The map's current viewport, recorded by setViewport as soon as the map settles. */
  lastMapBounds: MapBounds | null
  /** The map's current zoom (integer). */
  lastMapZoom: number | null
  isLoading: boolean
  availableTags: PublicTag[]
  /**
   * Which user-content layers are visible on the map. Sent verbatim to the
   * backend as the `kinds` query param on cluster fetches; toggling
   * invalidates the bounds cache and triggers a refetch. The non-empty
   * invariant required by the wire schema is enforced upstream by
   * MapLayerControl, which disables the last-remaining checkbox.
   */
  selectedLayers: UserContentKind[]
}

export const useFindProfileStore = defineStore('findProfile', {
  state: (): FindProfileStoreState => ({
    clusterFeatures: [] as MapFeature[],
    clusterBounds: null,
    lastMapBounds: null,
    lastMapZoom: null,
    isLoading: false,
    availableTags: [] as PublicTag[],
    selectedLayers: [...USER_CONTENT_KINDS],
  }),

  actions: {
    async findClustersForMapBounds(
      bounds: MapBounds,
      zoom: number
    ): Promise<StoreVoidSuccess | StoreError> {
      // Supercluster requires integer zoom; Leaflet can report fractional values
      // during fitBounds or mid-animation.
      zoom = Math.round(zoom)

      if (clusterAbortController) {
        clusterAbortController.abort()
      }
      const controller = new AbortController()
      clusterAbortController = controller

      const tagIds = useSearchStore().selectedTagIds
      const sig = tagSignature(tagIds)
      const kinds = this.selectedLayers
      const kindsSig = kindsSignature(kinds)

      const sameTags = sig === cachedClusterTagSig
      const sameKinds = kindsSig === cachedClusterKindsSig
      const zoomChanged = cachedClusterZoom !== zoom
      if (
        sameTags &&
        sameKinds &&
        !zoomChanged &&
        this.clusterBounds &&
        boundsContain(this.clusterBounds, bounds)
      ) {
        this.isLoading = false
        return storeSuccess()
      }

      try {
        this.isLoading = true

        const paddedBounds = padBounds(bounds, 0.3)
        const res = await safeApiCall(() =>
          api.get('/find/clusters', {
            params: {
              ...paddedBounds,
              zoom,
              tagIds: tagIdsParam(tagIds),
              kinds: kindsParam(kinds),
            },
            signal: controller.signal,
          })
        )

        const parsed = ClusterMapResponseSchema.parse(res.data)
        this.clusterFeatures = parsed.features
        this.availableTags = parsed.tags
        this.clusterBounds = paddedBounds
        cachedClusterZoom = zoom
        cachedClusterTagSig = sig
        cachedClusterKindsSig = kindsSig

        return storeSuccess()
      } catch (error: any) {
        if (error instanceof CanceledError) {
          return storeSuccess()
        }
        this.clusterFeatures = []
        this.clusterBounds = null
        return storeError(error, 'Failed to fetch map clusters')
      } finally {
        if (clusterAbortController === controller) {
          this.isLoading = false
        }
      }
    },

    /**
     * Records the map's viewport. Called as soon as the map settles, ahead
     * of the (debounced) cluster fetch, so everything reading the viewport
     * (the grid, its button) follows the map without lag.
     */
    setViewport(bounds: MapBounds, zoom: number): void {
      this.lastMapBounds = bounds
      this.lastMapZoom = Math.round(zoom)
    },

    /**
     * Unified bounds handler — deduplicates viewport, then fetches
     * clusters (including posts and tags) in a single request.
     */
    async fetchBounds(bounds: MapBounds, zoom: number): Promise<void> {
      zoom = Math.round(zoom)
      if (sameViewport(lastFetchedBounds, lastFetchedZoom, bounds, zoom)) return
      lastFetchedBounds = bounds
      lastFetchedZoom = zoom
      await this.findClustersForMapBounds(bounds, zoom)
    },

    async fetchProfileForPopup(
      profileId: string,
      signal?: AbortSignal
    ): Promise<PublicProfile | null> {
      const cached = popupCache.get(profileId)
      if (cached) {
        // LRU touch — re-insert moves the key to the end of insertion order.
        popupCache.delete(profileId)
        popupCache.set(profileId, cached)
        return cached
      }

      try {
        const res = await safeApiCall(() =>
          api.get<GetPublicProfileResponse>(`/profiles/${profileId}`, { signal })
        )
        const profile = res.data.profile
        if (popupCache.size >= POPUP_CACHE_MAX) {
          // Map iteration is insertion-ordered; combined with the touch above
          // this evicts the least-recently-used entry.
          const firstKey = popupCache.keys().next().value!
          popupCache.delete(firstKey)
        }
        popupCache.set(profileId, profile)
        return profile
      } catch {
        return null
      }
    },

    async refetchBounds(): Promise<void> {
      invalidateBoundsCache()
      this.clusterBounds = null
      if (this.lastMapBounds && this.lastMapZoom !== null) {
        await this.findClustersForMapBounds(this.lastMapBounds, this.lastMapZoom)
      }
    },

    teardown() {
      if (clusterAbortController) {
        clusterAbortController.abort()
        clusterAbortController = null
      }
      invalidateBoundsCache()
      this.clusterFeatures = []
      this.clusterBounds = null
      this.lastMapBounds = null
      this.lastMapZoom = null
      this.isLoading = false
      this.availableTags = []
      this.selectedLayers = [...USER_CONTENT_KINDS]
    },
  },
})

bus.on('auth:logout', () => {
  useFindProfileStore().teardown()
})

bus.on('profile:dating-prefs-updated', () => {
  useFindProfileStore().refetchBounds()
})

bus.on('profile:blocked', () => {
  useFindProfileStore().refetchBounds()
})

bus.on('usercontent:mutated', () => {
  useFindProfileStore().refetchBounds()
})
