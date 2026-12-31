<script setup lang="ts">
import { computed, onActivated, onMounted, provide, ref, toRef, useTemplateRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import { useRoute, useRouter } from 'vue-router'

import { useToast } from 'vue-toastification'
import { useI18n } from 'vue-i18n'
import { useBootstrap } from '@/lib/bootstrap'
import { useOwnerProfileStore } from '@/features/myprofile/stores/ownerProfileStore'
import { useBrowseViewModel } from '../composables/useBrowseViewModel'
import { useSearchStore } from '@/features/browse/stores/searchStore'
import { useFindProfileStore } from '@/features/browse/stores/findProfileStore'
import { isValidLatLng, SEARCH_FOCUS_ZOOM, toLatLng } from '@/features/map/utils/mapUtils'
import { BROWSE_GRID_MIN_ZOOM, MAP_DEFAULT_CENTER } from '@shared/maps'
import {
  useDetailRouteState,
  detailRoute,
  GRID_ROUTE,
} from '@/features/shared/composables/useDetailRouteState'
import { useAppShellState } from '@/features/app/composables/useAppShellState'
import { useDetailPanel } from '@/features/app/composables/useDetailPanel'
import { useBrowseGridStore } from '@/features/browse/stores/browseGridStore'
import { countFeaturesInBounds } from '@/features/browse/utils/boundsUtils'
import { browseItemTarget } from '@/features/browse/utils/browseListItem'
import { isMdUp } from '@/lib/responsive'
import { useAreaName } from '@/features/geocoding/composables/useAreaName'
import { useGridUrlSync } from '../composables/useGridUrlSync'
import type { GeocodingResult } from '@/features/geocoding/composables/useGeocoder'
import type { MapBounds, MapTarget } from '@/features/map/types/map.types'

import OsmPoiMap from '@/features/map/components/OsmPoiMap.vue'
import MapLayerControl from '@/features/map/components/MapLayerControl.vue'
import MapPlaceholder from '@/features/shared/components/MapPlaceholder.vue'
import SearchBar from '../components/SearchBar.vue'
import ProfileMapCard from '../components/ProfileMapCard.vue'
import PublicProfileView from '@/features/publicprofile/components/PublicProfileView.vue'

import {
  renderProfileMarkerHtml,
  renderHiddenProfileMarkerHtml,
} from '@/features/publicprofile/components/profileMarkerIcon'
import { useProfilePhotoAccess } from '@/features/images/composables/useProfilePhotoAccess'
import { renderPostMapIconHtml } from '@/features/posts/components/postMapIcon'
import { renderEventMapIconHtml } from '@/features/events/components/eventMapIcon'
import { renderCommunityMapIconHtml } from '@/features/community/components/communityMapIcon'

import PostMapPopup from '@/features/posts/components/PostMapPopup.vue'
import EventMapPopup from '@/features/events/components/EventMapPopup.vue'
import EventFullView from '@/features/events/components/EventFullView.vue'
import CommunityMapPopup from '@/features/community/components/CommunityMapPopup.vue'
import CommunityFullView from '@/features/community/components/CommunityFullView.vue'

import type { MapPoi } from '@/features/map/types/map.types'
import PostFullView from '@/features/posts/components/PostFullView.vue'
import OwnerDrawerControls from '../components/OwnerDrawerControls.vue'
import NearbyFeatures from '../components/NearbyFeatures.vue'
import BrowseGridChip from '../components/BrowseGridChip.vue'
import BrowseGridPanel from '../components/BrowseGridPanel.vue'
import { useMatchQueueStore } from '@/features/matchqueue/stores/matchQueueStore'
import MatchQueuePanel from '@/features/matchqueue/components/MatchQueuePanel.vue'
import type { BrowseListItem } from '@zod/browse/browseList.dto'
import type { PublicTag } from '@zod/tag/tag.dto'
import { useUserContentStore } from '@/features/userContent/stores/userContentStore'
import { toGeoPoint, type GeoPoint } from '@zod/dto/location.dto'
import type { UserContentMetadata } from '@zod/userContent/userContent.dto'
import InviteCtaShareDialog from '@/features/app/components/InviteCtaShareDialog.vue'
import type { SharePayload } from '@/features/app/components/ShareSheet.vue'

// Component name must be 'AppShell' for KeepAlive to identify it correctly
defineOptions({ name: 'AppShell' })

// ── View model ────────────────────────────────────────────────────
const {
  viewerProfile,
  isNoOneAround,
  clusters,
  allPois,
  availableTags,
  activePoi,
  onSelectionClear,
  onBoundsChanged,
  fetchPopupData,
} = useBrowseViewModel()

const findProfileStore = useFindProfileStore()

// Ephemeral tag filter state (client-only). Changing it triggers a refetch
// of the current viewport so the map reflects the new filter immediately.
const searchStore = useSearchStore()
const { selectedTags, selectedTagIds } = storeToRefs(searchStore)
watch(selectedTagIds, () => {
  findProfileStore.refetchBounds()
})

const { selectedLayers, lastMapBounds, lastMapZoom, clusterFeatures } =
  storeToRefs(findProfileStore)

// Placeholder visibility. Flipped by @map:ready from OsmPoiMap once the
// first tile load completes. Hoisted out of OsmPoiMap so it paints from
// first render — i.e. before initialMapCenter resolves and the map mounts.
const isMapReady = ref(false)
// Height of the nearby-content panel over the map's bottom edge, which the
// map's zoom controls sit above.
const nearbyPanelHeight = ref(0)
function onMapReady() {
  isMapReady.value = true
}

// Initial center for the map's first mount. Read once by OsmPoiMap; not
// reactive after mount. Falls back to MAP_DEFAULT_CENTER when the viewer
// profile has no resolved coordinates so the map still mounts and renders.
const initialMapCenter = computed<[number, number]>(() => {
  const fromProfile = toLatLng(viewerProfile.value?.location)
  return isValidLatLng(fromProfile) ? fromProfile : MAP_DEFAULT_CENTER
})

const highlightedLocation = ref<[number, number] | null>(null)
function onLocationSet(point: GeoPoint) {
  highlightedLocation.value = [point.lat, point.lon]
}

// Per-kind dispatch for marker icons and popup components. The discriminator
// is `poi.kind` from the cluster service's PointFeature; profiles fall through
// the default branch.
const { canSeeOthersPhotos, canSeePhotosOf } = useProfilePhotoAccess()
// Reading canSeeOthersPhotos here makes the resolver change identity when the
// viewer's hasFace flips, which tells the map to re-render existing markers.
const iconResolver = computed(() => {
  void canSeeOthersPhotos.value
  return (poi: MapPoi) => {
    if (poi.kind === 'post') return renderPostMapIconHtml
    if (poi.kind === 'event') return renderEventMapIconHtml
    if (poi.kind === 'community') return renderCommunityMapIconHtml
    return canSeePhotosOf(poi) ? renderProfileMarkerHtml : renderHiddenProfileMarkerHtml
  }
})

const popupResolver = computed(() => (poi: MapPoi) => {
  if (poi.kind === 'post') return PostMapPopup
  if (poi.kind === 'event') return EventMapPopup
  if (poi.kind === 'community') return CommunityMapPopup
  return ProfileMapCard
})

provide('viewerProfile', toRef(viewerProfile))

// ── Route-driven detail panel ──────────────────────────────────────
const router = useRouter()
const route = useRoute()
const toast = useToast()
const { t } = useI18n()
const ownerProfileStore = useOwnerProfileStore()
const contentStore = useUserContentStore()

const { detail, isGridOpen } = useDetailRouteState()
const panel = useDetailPanel()

// Invite-CTA share payload — site-level, not content-specific.
const shareInvitePayload = computed<SharePayload>(() => ({
  title: t('uicomponents.share_dialog.share_title', { siteName: __APP_CONFIG__.SITE_NAME }),
  text: t('uicomponents.share_dialog.share_text', {
    siteName: __APP_CONFIG__.SITE_NAME,
    publicName: viewerProfile.value?.publicName || '',
  }),
  url: window.location.origin,
}))

// Sync activePoi with route for map visual state + post detail panel source data
watch(
  detail,
  (d) => {
    if (!d) {
      onSelectionClear()
      return
    }
    const found = allPois.value.find((p) => p.id === d.id)
    activePoi.value = found ?? null
  },
  { immediate: true }
)

// Drive the global detail panel from the route.
watch(
  detail,
  async (d) => {
    if (!d) {
      panel.close()
      return
    }
    if (d.type === 'profile') {
      panel.show(PublicProfileView, { profileId: d.id })
    } else if (d.type === 'post') {
      const result = await contentStore.fetchPublicPost(d.id)
      if (result.success && result.data) {
        panel.show(PostFullView, { post: result.data.post })
      } else {
        toast.error(t('posts.messages.error_load'))
        panel.close()
        router.replace(closeDetailRoute())
      }
    } else if (d.type === 'event') {
      const result = await contentStore.fetchPublicEvent(d.id)
      if (result.success && result.data) {
        panel.show(EventFullView, { event: result.data.event })
      } else {
        toast.error(t('events.messages.error_load'))
        panel.close()
        router.replace(closeDetailRoute())
      }
    } else if (d.type === 'community') {
      const result = await contentStore.fetchPublicCommunity(d.id)
      if (result.success && result.data) {
        panel.show(CommunityFullView, { community: result.data.community })
      } else {
        toast.error(t('community.messages.error_load'))
        panel.close()
        router.replace(closeDetailRoute())
      }
    }
  },
  { immediate: true }
)

watch(
  () => panel.isOpen.value,
  (open) => {
    if (!open && detail.value) {
      router.replace(closeDetailRoute())
    }
  }
)

// ── Navigation helpers ─────────────────────────────────────────────
function openProfileDrawer() {
  router.push({ name: 'Me' })
}

function openInboxDrawer() {
  router.push({ name: 'Inbox' })
}

// Details open over whatever the user is looking at: the map, or the grid.
function handlePostSelect(post: { id: string }) {
  router.push(detailRoute('post', post.id, gridQuery.value))
}
function handleEventSelect(event: { id: string }) {
  router.push(detailRoute('event', event.id, gridQuery.value))
}
function handleCommunitySelect(community: { id: string }) {
  router.push(detailRoute('community', community.id, gridQuery.value))
}
function handleProfileSelect(profile: { id: string }) {
  router.push(detailRoute('profile', profile.id, gridQuery.value))
}

// ── Zoom restore ───────────────────────────────────────────────────
// Picking an item in the nearby strip or in search flies the map to it;
// closing its detail brings back the zoom the user had before. Marker clicks
// don't move the map, so they store nothing.
const mapRef = useTemplateRef('mapRef')
const zoomBeforeDetail = ref<number | null>(null)

function rememberZoom() {
  // Picking another item while a detail is open keeps the original zoom.
  zoomBeforeDetail.value ??= lastMapZoom.value
}

watch(detail, (d) => {
  const zoom = zoomBeforeDetail.value
  if (d || zoom === null) return
  zoomBeforeDetail.value = null
  // lastMapZoom is the last settled zoom: still the stored one while the map
  // is flying to the item. Anything else means the user zoomed since.
  if (lastMapZoom.value === SEARCH_FOCUS_ZOOM || lastMapZoom.value === zoom) {
    mapRef.value?.zoomTo(zoom)
  }
})

function onSearchSelect(select: (item: { id: string }) => void, item: { id: string }) {
  rememberZoom()
  select(item)
}

// ── Browse grid ────────────────────────────────────────────────────
// The grid mirrors the map: it lists what is inside the map's current
// bounds, with the same tag and layer filters (loaded below, once the URL
// sync is set up).
const gridStore = useBrowseGridStore()

// The grid lists everything in the map area; below a minimum zoom the map
// offers no way into it, so whole regions can't be listed at once.
const canOpenGridFromMap = computed(
  () => lastMapZoom.value !== null && lastMapZoom.value >= BROWSE_GRID_MIN_ZOOM
)

const gridChipCount = computed(() =>
  lastMapBounds.value ? countFeaturesInBounds(clusterFeatures.value, lastMapBounds.value) : 0
)

// The grid's query (tags, map area) while the grid or a detail over it is
// open; details over the grid carry it so closing them restores the grid.
const gridQuery = computed(() => (isGridOpen.value ? route.query : null))

function closeDetailRoute() {
  return gridQuery.value ? { name: GRID_ROUTE, query: gridQuery.value } : { name: 'Browse' }
}

function openGrid() {
  router.push(gridRoute())
}

// A cluster that does not split any further opens the grid, listing its
// members first; the map has already centred on it.
function onMaxZoomCluster() {
  if (!isGridOpen.value) openGrid()
}

// Zooming the map out below the grid button's minimum zoom closes an open
// grid, so the grid is never left listing a wide area.
watch(canOpenGridFromMap, (canOpen) => {
  if (!canOpen && isGridOpen.value) closeOverlay()
})

/** The name of the route the current one was opened from, if any. */
function previousRouteName() {
  const back = window.history.state?.back
  return back ? router.resolve(back).name : null
}

// Closes the grid or the match queue, back to the map.
function closeOverlay() {
  // Step back when the overlay was opened from the map, so the back button
  // doesn't reopen it; otherwise (deep link) replace it with the map.
  if (previousRouteName() === 'Browse') router.back()
  else router.replace({ name: 'Browse' })
}

function onGridSelect(item: BrowseListItem) {
  const { type, id } = browseItemTarget(item)
  router.push(detailRoute(type, id, route.query))
}

// Hovering a grid card emphasises its pin; only where the map is visible
// next to the grid.
const hoveredGridItem = ref<MapTarget | null>(null)
const emphasizedPoi = computed(() => (isMdUp.value ? hoveredGridItem.value : null))
function onGridHover(item: BrowseListItem | null) {
  if (!item) {
    hoveredGridItem.value = null
    return
  }
  const { id, point } = browseItemTarget(item)
  hoveredGridItem.value = { id, point }
}
// The panel unmounts on close without a mouseleave.
watch(isGridOpen, (open) => {
  if (!open) hoveredGridItem.value = null
})

const pulsePoi = ref<MapTarget | null>(null)

function onGridLocate(item: BrowseListItem) {
  const { id, point } = browseItemTarget(item)
  if (point) highlightedLocation.value = [point.lat, point.lon]
  pulsePoi.value = { id, point }
  // On phones the grid covers the map: close it to show the item.
  if (!isMdUp.value) closeOverlay()
}

function onGridTagToggle(tag: PublicTag) {
  searchStore.toggleTag(tag)
}

// Header name of the map area ("Szentendre & around"), looked up only while
// the grid is open.
const { name: gridAreaName } = useAreaName(lastMapBounds, isGridOpen)

// Picking a place fits the map to it. The map then reports its new bounds,
// which reloads the grid and renames the area through the watchers above.
const focusBounds = ref<MapBounds | null>(null)
function onGridPlaceSelect(place: GeocodingResult) {
  if (place.bounds) focusBounds.value = { ...place.bounds }
  else highlightedLocation.value = [place.lat, place.lon]
}

// Tags and map area live in the grid URL, so a grid link can be shared.
const {
  gridRoute,
  since: gridSince,
  clearSince,
} = useGridUrlSync({
  bounds: lastMapBounds,
  selectedTags,
  setTags: (tags) => searchStore.setTags(tags),
  fitBounds: (bounds) => {
    focusBounds.value = { ...bounds }
  },
})

// Load the grid for the map area, filters and "new since" while it is open.
watch(
  [isGridOpen, lastMapBounds, selectedTagIds, selectedLayers, gridSince],
  ([open, bounds, tagIds, kinds, since]) => {
    if (!open || !bounds) return
    gridStore.load({ bounds, tagIds, kinds, since })
  },
  { immediate: true }
)

// NearbyFeatures lives outside the map, so picking an item there must move the
// map for context. Map-marker clicks (handleMarkerSelect) and SearchBar's
// post:select don't need this — the marker click is already on-screen, and
// SearchBar emits its own location:set alongside post:select.
function onNearbyItemSelect(item: UserContentMetadata) {
  rememberZoom()
  if (item.location) {
    const point = toGeoPoint(item.location)
    if (point) {
      highlightedLocation.value = [point.lat, point.lon]
      pulsePoi.value = { id: item.id, point }
    }
  }
  if (item.kind === 'post') handlePostSelect({ id: item.id })
  else if (item.kind === 'event') handleEventSelect({ id: item.id })
  else if (item.kind === 'community') handleCommunitySelect({ id: item.id })
}

function handleMarkerSelect(id: string) {
  const poi = allPois.value.find((p) => p.id === id)
  if (!poi) return
  if (poi.kind === 'post') handlePostSelect({ id })
  else if (poi.kind === 'event') handleEventSelect({ id })
  else if (poi.kind === 'community') handleCommunitySelect({ id })
  else handleProfileSelect({ id })
}

// ── Match queue ────────────────────────────────────────────────────
const matchQueueStore = useMatchQueueStore()
const isMatchQueueOpen = computed(() => route.name === 'MatchQueue')

function openMatchQueue() {
  router.push({ name: 'MatchQueue' })
}

/** Back to the grid when the queue was opened from there, else to the map. */
function closeMatchQueue() {
  if (previousRouteName() === GRID_ROUTE) router.back()
  else closeOverlay()
}

// The dot on its button: loaded with the profile and when dating is switched
// on, cleared when it is switched off. Also refreshed in onActivated below.
watch(
  () => viewerProfile.value?.isDatingActive,
  () => matchQueueStore.refreshStatus()
)

// The inbox and the user's own pages are drawers over this same instance, so
// coming back from them doesn't activate it. Details do not count: they are
// opened too often for the endpoint's rate limit.
const { drawerType } = useAppShellState()
watch(drawerType, (type) => {
  if (!type) void matchQueueStore.refreshStatus()
})

// The queue is only for people with dating on.
watch(
  [isMatchQueueOpen, viewerProfile],
  ([open, profile]) => {
    if (open && profile && !profile.isDatingActive) router.replace({ name: 'MeDating' })
  },
  { immediate: true }
)

// ── Onboarding guard ───────────────────────────────────────────────
// TODO: remove (#1718). Only for sessions from before router/onboardingGate.ts.
function checkOnboarding(): boolean {
  if (ownerProfileStore.profile && !ownerProfileStore.profile.isOnboarded) {
    router.replace({ name: 'Onboarding' })
    return true
  }
  return false
}

// ── Lifecycle ──────────────────────────────────────────────────────
const isInitialized = ref(false)

async function initialize() {
  if (!ownerProfileStore.profile) return
  const { lastMapBounds: bounds, lastMapZoom: zoom } = findProfileStore
  if (bounds && zoom !== null) {
    await findProfileStore.fetchBounds(bounds, zoom)
  }
  isInitialized.value = true
}

onActivated(async () => {
  if (checkOnboarding()) return
  void matchQueueStore.refreshStatus()
  if (!isInitialized.value) {
    await initialize()
  }
})

onMounted(async () => {
  await useBootstrap().bootstrap()
  if (checkOnboarding()) return
  await initialize()
})
</script>

<template>
  <div
    class="map-region h-100 position-relative overflow-hidden"
    :class="{ 'grid-open': isGridOpen }"
  >
    <div
      class="search-bar-wrapper position-absolute w-100 top-0 end-0 d-flex align-items-start justify-content-end gap-2 p-2 pe-0 pe-md-2"
      style="z-index: 1010"
      :inert="isMatchQueueOpen || undefined"
    >
      <div class="flex-grow-1 min-w-0">
        <SearchBar
          :viewer-profile="viewerProfile"
          :available-tags="availableTags"
          @location:set="onLocationSet"
          @profile:select="onSearchSelect(handleProfileSelect, $event)"
          @post:select="onSearchSelect(handlePostSelect, $event)"
          @event:select="onSearchSelect(handleEventSelect, $event)"
          @community:select="onSearchSelect(handleCommunitySelect, $event)"
        />
      </div>

      <div class="flex-shrink-0 flex-grow-0">
        <OwnerDrawerControls
          @open:inbox="openInboxDrawer()"
          @open:profile="openProfileDrawer()"
          @open:matches="openMatchQueue()"
        />
      </div>
    </div>
    <main
      class="list-view d-flex flex-column justify-content-start"
      :inert="isMatchQueueOpen || undefined"
    >
      <div class="overflow-auto hide-scrollbar flex-grow-1 position-relative">
        <InviteCtaShareDialog
          :trigger="isNoOneAround"
          :payload="shareInvitePayload"
        >
          {{
            t('profiles.browse.no_results_cta_title', { city: viewerProfile?.location.cityName })
          }}
        </InviteCtaShareDialog>

        <MapPlaceholder
          v-if="!isMapReady"
          class="position-absolute top-0 start-0 w-100 h-100 opacity-25"
        />

        <OsmPoiMap
          v-if="viewerProfile"
          ref="mapRef"
          :items="allPois"
          :clusters="clusters"
          :icon-resolver="iconResolver"
          :initial-center="initialMapCenter"
          :highlighted-location="highlightedLocation"
          :focus-bounds="focusBounds"
          :emphasized-poi="emphasizedPoi"
          :pulse-poi="pulsePoi"
          :popup-resolver="popupResolver"
          :fetch-popup-data="fetchPopupData"
          :controls-bottom-inset="isGridOpen ? 0 : nearbyPanelHeight"
          class="h-100"
          @item:select="handleMarkerSelect"
          @bounds:changed="onBoundsChanged"
          @map:ready="onMapReady"
          @cluster:max-zoom="onMaxZoomCluster"
        >
          <template #tools>
            <MapLayerControl v-model="selectedLayers" />
          </template>
        </OsmPoiMap>

        <NearbyFeatures
          v-if="!isGridOpen && !isMatchQueueOpen"
          :items="contentStore.feedItems"
          @item:select="onNearbyItemSelect"
          @height:changed="nearbyPanelHeight = $event"
        />

        <BrowseGridChip
          v-if="!isGridOpen && !isMatchQueueOpen && canOpenGridFromMap"
          class="browse-grid-chip-position position-absolute start-50 translate-middle-x"
          :count="gridChipCount"
          :loading="findProfileStore.isLoading"
          @open="openGrid"
        />
      </div>
    </main>

    <!-- Slides in and out like the owner drawer (Bootstrap offcanvas). -->
    <Transition name="grid-drawer">
      <BrowseGridPanel
        v-if="isGridOpen"
        v-model:kinds="selectedLayers"
        class="browse-grid-overlay"
        :area-name="gridAreaName"
        :items="gridStore.items"
        :has-more="gridStore.hasMore"
        :is-loading="gridStore.isLoading"
        :is-loading-more="gridStore.isLoadingMore"
        :selected-tags="selectedTags"
        :available-tags="availableTags"
        :share-payload="shareInvitePayload"
        :since="gridSince"
        @since:clear="clearSince"
        @close="closeOverlay"
        @place:select="onGridPlaceSelect"
        @select="onGridSelect"
        @locate="onGridLocate"
        @hover="onGridHover"
        @tag:add="onGridTagToggle"
        @tag:remove="onGridTagToggle"
        @load-more="gridStore.loadMore()"
      />
    </Transition>

    <Transition name="grid-drawer">
      <MatchQueuePanel
        v-if="isMatchQueueOpen && viewerProfile?.isDatingActive"
        class="match-queue-overlay"
        @close="closeMatchQueue"
        @browse-map="closeOverlay"
      />
    </Transition>
  </div>
</template>

<style scoped lang="scss">
@import 'bootstrap/scss/functions';
@import 'bootstrap/scss/variables';
@import 'bootstrap/scss/mixins';

.list-view {
  // dvh, not vh: on mobile 100vh is the viewport with the browser toolbar
  // retracted, so the map ran under the visible bottom edge while the
  // fixed-position nearby panel (and the controls inset above it) did not.
  height: 100dvh;
}
// The wrapper grows with its content (on phones the owner controls stack
// into a tall panel), so it must not paint or catch clicks itself: only
// its controls take clicks, and the fade is a fixed-height strip behind
// the search row instead of the wrapper's background.
.search-bar-wrapper {
  pointer-events: none;

  > * {
    pointer-events: auto;
  }

  &::before {
    content: '';
    position: absolute;
    inset: 0 0 auto;
    height: 3.5rem;
    z-index: -1;
    background: linear-gradient(to bottom, var(--surface-inset-bg), transparent);
  }
}

// Below the search bar row; the bottom edge belongs to NearbyFeatures.
.browse-grid-chip-position {
  top: 4.5rem;
  z-index: 1006;
}

$grid-panel-width: 26rem;

// Full-screen overlay on phones; a right-hand panel over the live map from md.
.browse-grid-overlay {
  position: absolute;
  inset: 0;
  z-index: 1020;

  @include media-breakpoint-up(md) {
    left: auto;
    width: $grid-panel-width;
    border-left: 1px solid var(--bs-border-color);
    box-shadow: var(--bs-box-shadow);
  }
}

// Covers the map and its controls at every width.
.match-queue-overlay {
  position: absolute;
  inset: 0 0 auto;
  // As for .list-view: keeps the buttons above a mobile browser's toolbar.
  height: 100dvh;
  z-index: 1020;
}

// Same motion as Bootstrap's offcanvas (the owner drawer): in from the right.
.grid-drawer-enter-active,
.grid-drawer-leave-active {
  @include transition(transform $offcanvas-transition-duration ease-in-out);
}
.grid-drawer-enter-from,
.grid-drawer-leave-to {
  transform: translateX(100%);
}

// Keep the search bar and owner controls clear of the grid panel.
@include media-breakpoint-up(md) {
  .grid-open .search-bar-wrapper {
    padding-right: calc(#{$grid-panel-width} + 0.5rem) !important;
  }
}
</style>
