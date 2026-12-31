import { enableAutoUnmount, mount } from '@vue/test-utils'
import { afterEach, describe, it, expect, beforeEach, vi } from 'vitest'
import { defineComponent, h, KeepAlive, nextTick, ref, computed, type Component } from 'vue'
import { setActivePinia, createPinia } from 'pinia'
vi.mock('vue-i18n', () => ({ useI18n: () => ({ t: (k: string) => k }) }))

const toastInfo = vi.fn()
vi.mock('vue-toastification', () => ({ useToast: () => ({ info: toastInfo }) }))

const mockZoomTo = vi.hoisted(() => vi.fn())

// stub child components
vi.mock('@/features/map/components/OsmPoiMap.vue', () => ({
  default: {
    name: 'OsmPoiMap',
    template: '<div class="map-view"><div class="osm-poi-map" /><slot name="tools" /></div>',
    props: [
      'items',
      'clusters',
      'iconResolver',
      'initialCenter',
      'highlightedLocation',
      'focusBounds',
      'emphasizedPoi',
      'pulsePoi',
      'popupResolver',
      'fetchPopupData',
    ],
    emits: ['map:ready', 'item:select', 'bounds:changed'],
    methods: { zoomTo: mockZoomTo },
  },
}))
vi.mock('@/features/shared/components/MapPlaceholder.vue', () => ({
  default: {
    name: 'MapPlaceholder',
    template: '<div class="map-placeholder-stub" />',
  },
}))
vi.mock('../../components/ProfileMapCard.vue', () => ({
  default: { template: '<div class="profile-map-card" />' },
}))
const mockPanelOpen = ref(false)
vi.mock('@/features/app/composables/useDetailPanel', () => ({
  useDetailPanel: () => ({
    isOpen: mockPanelOpen,
    show: vi.fn(),
    close: vi.fn(),
  }),
}))
vi.mock('@/features/publicprofile/components/PublicProfileView.vue', () => ({
  default: { template: '<div class="public-profile-view" />', props: ['profileId'] },
}))
vi.mock('@/features/posts/components/PostMapPopup.vue', () => ({
  default: { template: '<div class="post-map-popup" />', props: ['item'] },
}))
vi.mock('@/features/posts/components/PostFullView.vue', () => ({
  default: { template: '<div class="post-full-view" />', props: ['post'] },
}))
vi.mock('@/features/community/components/CommunityFullView.vue', () => ({
  default: { template: '<div class="community-full-view" />', props: ['community'] },
}))
vi.mock('@/features/browse/components/OwnerDrawerControls.vue', () => ({
  default: {
    name: 'OwnerDrawerControls',
    template: '<div class="owner-drawer-controls" />',
    emits: ['open:inbox', 'open:profile', 'open:matches'],
  },
}))
vi.mock('../../components/NearbyFeatures.vue', () => ({
  default: {
    name: 'NearbyFeatures',
    template: '<div class="nearby-features-stub" />',
    props: ['items'],
    emits: ['item:select'],
  },
}))
const { renderProfileMarkerHtml, renderHiddenProfileMarkerHtml } = vi.hoisted(() => ({
  renderProfileMarkerHtml: () => '<div class="photo" />',
  renderHiddenProfileMarkerHtml: () => '<div class="hidden-photo" />',
}))
vi.mock('@/features/publicprofile/components/profileMarkerIcon', () => ({
  renderProfileMarkerHtml,
  renderHiddenProfileMarkerHtml,
}))
vi.mock('@/features/posts/components/postMapIcon', () => ({
  renderPostMapIconHtml: () => '<div />',
}))
vi.mock('@/features/posts/components/PostMarker.vue', () => ({
  default: { template: '<div />' },
}))
vi.mock('../../components/SearchBar.vue', () => ({
  default: {
    name: 'SearchBar',
    template: '<div class="search-bar" />',
    props: ['viewerProfile', 'availableTags'],
    emits: ['location:set'],
  },
}))

vi.mock('@/features/map/components/MapLayerControl.vue', () => ({
  default: {
    name: 'MapLayerControl',
    template: '<div class="map-layer-control-stub" />',
    props: ['modelValue'],
    emits: ['update:modelValue'],
  },
}))

const mockToggleTag = vi.fn()
const mockSetTags = vi.fn()
vi.mock('@/features/browse/stores/searchStore', () => ({
  useSearchStore: () => ({
    selectedTags: ref([]),
    selectedTagIds: ref<string[]>([]),
    toggleTag: mockToggleTag,
    setTags: mockSetTags,
    clearTags: vi.fn(),
    reset: vi.fn(),
  }),
}))

// Shared VM state that tests can mutate
const vmState = {
  viewerProfile: ref<Record<string, any>>({
    isSocialActive: true,
    location: { country: 'HU', cityName: 'Budapest', lat: 47.5, lon: 19.0 },
  }),
  isNoOneAround: ref(false),
  isLoading: ref(false),
  haveResults: ref(true),
  clusters: ref([]),
  allPois: ref([]),
  profilePois: ref([]),
  availableTags: ref([]),
  activePoi: ref(null),
  onSelectionClear: vi.fn(),
  onBoundsChanged: vi.fn(),
  fetchPopupData: vi.fn(),
}

vi.mock('../../composables/useBrowseViewModel', () => ({
  useBrowseViewModel: () => vmState,
}))

// findProfileStore is real (so storeToRefs works); spies attach in beforeEach.
import { useFindProfileStore } from '@/features/browse/stores/findProfileStore'

const mockFeedItems = ref<any[]>([])
vi.mock('@/features/userContent/stores/userContentStore', () => ({
  useUserContentStore: () => ({
    fetchPublicPost: vi.fn().mockResolvedValue({ success: false }),
    fetchPublicEvent: vi.fn().mockResolvedValue({ success: false }),
    fetchPublicCommunity: vi.fn().mockResolvedValue({ success: false }),
    get feedItems() {
      return mockFeedItems.value
    },
  }),
}))

vi.mock('@/assets/icons/interface/target-2.svg', () => ({
  default: { template: '<svg class="icon-target" />' },
}))

const mockPush = vi.fn()
const mockReplace = vi.fn()
const mockBack = vi.fn()
const mockRouteName = ref('Browse')
const mockRouteQuery = ref<Record<string, string>>({})

vi.mock('vue-router', () => ({
  useRouter: () => ({
    push: mockPush,
    back: mockBack,
    replace: mockReplace,
    resolve: (path: string) => ({
      name: { '/browse': 'Browse', '/browse/grid?tags=t1': 'BrowseGrid' }[path],
    }),
  }),
  useRoute: () => ({
    get name() {
      return mockRouteName.value
    },
    get query() {
      return mockRouteQuery.value
    },
  }),
}))

vi.mock('@/features/app/components/OwnerDrawerOrchestrator.vue', () => ({
  default: { template: '<div class="owner-drawer-stub" />' },
}))
vi.mock('@/lib/bootstrap', () => ({
  useBootstrap: () => ({ bootstrap: vi.fn().mockResolvedValue(undefined) }),
}))
vi.mock('@/features/app/composables/useNotificationState', () => ({
  useNotificationState: () => ({
    hasUnreadMessages: ref(false),
    hasMatchNotifications: ref(false),
  }),
}))
const ownerProfileState = vi.hoisted(() => ({
  profile: { id: 'me', publicName: 'Test', profileImages: [], hasFace: true, isOnboarded: true },
}))
vi.mock('@/features/myprofile/stores/ownerProfileStore', () => ({
  useOwnerProfileStore: () => ownerProfileState,
}))
vi.mock('@/assets/icons/interface/message.svg', () => ({
  default: { template: '<svg class="icon-message" />' },
}))
vi.mock('@/assets/icons/interface/user.svg', () => ({
  default: { template: '<svg class="icon-user" />' },
}))

const mockDetail = ref<{ type: 'profile' | 'post'; id: string } | null>(null)
const mockGridOpen = ref(false)

vi.mock('@/features/shared/composables/useDetailRouteState', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/features/shared/composables/useDetailRouteState')>()),
  useDetailRouteState: () => ({
    detail: computed(() => mockDetail.value),
    isGridOpen: computed(() => mockGridOpen.value),
  }),
}))

const mockIsMdUp = ref(false)
vi.mock('@/lib/responsive', () => ({
  get isMdUp() {
    return mockIsMdUp
  },
}))

const gridStoreMock = {
  items: [],
  total: 0,
  hasMore: false,
  isLoading: false,
  isLoadingMore: false,
  load: vi.fn(),
  loadMore: vi.fn(),
}
const mockAreaName = ref<string | null>(null)
const mockUseAreaName = vi.fn()
vi.mock('@/features/geocoding/composables/useAreaName', () => ({
  useAreaName: (...args: unknown[]) => {
    mockUseAreaName(...args)
    return { name: mockAreaName }
  },
}))

const mockGridRoute = { name: 'BrowseGrid', query: { tags: 't1' } }
type GridUrlSyncOpts = Parameters<
  (typeof import('../../composables/useGridUrlSync'))['useGridUrlSync']
>[0]
const mockUseGridUrlSync = vi.fn((_opts: GridUrlSyncOpts) => ({ gridRoute: () => mockGridRoute }))
vi.mock('../../composables/useGridUrlSync', () => ({
  useGridUrlSync: (opts: GridUrlSyncOpts) => mockUseGridUrlSync(opts),
}))

vi.mock('@/features/browse/stores/browseGridStore', () => ({
  useBrowseGridStore: () => gridStoreMock,
}))
vi.mock('../../components/BrowseGridChip.vue', () => ({
  default: {
    name: 'BrowseGridChip',
    template: '<button class="grid-chip-stub" @click="$emit(\'open\')" />',
    props: ['count', 'loading'],
    emits: ['open'],
  },
}))
vi.mock('../../components/BrowseGridPanel.vue', () => ({
  default: {
    name: 'BrowseGridPanel',
    template: '<div class="grid-panel-stub" />',
    props: [
      'areaName',
      'items',
      'total',
      'hasMore',
      'isLoading',
      'isLoadingMore',
      'selectedTags',
      'availableTags',
      'sharePayload',
      'kinds',
    ],
    emits: [
      'close',
      'place:select',
      'select',
      'locate',
      'hover',
      'tag:add',
      'tag:remove',
      'load-more',
      'update:kinds',
    ],
  },
}))

vi.mock('@/features/matchqueue/components/MatchQueuePanel.vue', () => ({
  default: {
    name: 'MatchQueuePanel',
    template: '<div class="match-queue-stub" />',
    emits: ['close', 'browse-map'],
  },
}))

const BButton = { template: '<button><slot /></button>' }
const BContainer = { template: '<div class="container"><slot /></div>' }
const InviteCtaShareDialog = {
  template: '<div class="share-dialog"><slot /></div>',
  props: ['trigger', 'payload'],
}

import BrowseProfiles from '../BrowseProfiles.vue'
import { useMatchQueueStore } from '@/features/matchqueue/stores/matchQueueStore'
import { BROWSE_GRID_MIN_ZOOM, MAP_DEFAULT_CENTER } from '@shared/maps'
import { SEARCH_FOCUS_ZOOM } from '@/features/map/utils/mapUtils'

// Views left mounted would react to the state the next test sets up.
enableAutoUnmount(afterEach)

describe('BrowseProfiles view', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    const findProfileStore = useFindProfileStore()
    vi.spyOn(findProfileStore, 'refetchBounds').mockResolvedValue(undefined)
    vi.spyOn(findProfileStore, 'fetchBounds').mockResolvedValue(undefined)
    vmState.isNoOneAround.value = false
    vmState.viewerProfile.value = {
      isSocialActive: true,
      location: { country: 'HU', cityName: 'Budapest', lat: 47.5, lon: 19.0 },
    }
    mockRouteName.value = 'Browse'
    mockDetail.value = null
    mockGridOpen.value = false
    mockPanelOpen.value = false
    mockRouteQuery.value = {}
    mockAreaName.value = null
    mockIsMdUp.value = false
    gridStoreMock.load.mockClear()
    mockToggleTag.mockClear()
    mockBack.mockClear()
    mockFeedItems.value = []
    toastInfo.mockClear()
    mockPush.mockClear()
    mockReplace.mockClear()
    mockZoomTo.mockClear()
  })

  const mountComponent = (component: Component = BrowseProfiles) => {
    return mount(component, {
      global: {
        stubs: {
          BButton,
          BContainer,
          InviteCtaShareDialog,
          NotificationDot: { template: '<span><slot /></span>' },
          ProfileImage: true,
          Teleport: true,
        },
        mocks: { $t: (k: string) => k },
      },
    })
  }

  it('does not show toast when there are no results (replaced by inline CTA)', async () => {
    vmState.isNoOneAround.value = false
    mountComponent()
    vmState.isNoOneAround.value = true
    await nextTick()
    expect(toastInfo).not.toHaveBeenCalled()
  })

  it('passes trigger=false to InviteCtaShareDialog when isNoOneAround is false', () => {
    vmState.isNoOneAround.value = false
    const wrapper = mountComponent()
    expect(wrapper.findComponent(InviteCtaShareDialog).props('trigger')).toBe(false)
  })

  it('passes trigger=true to InviteCtaShareDialog when isNoOneAround is true', () => {
    vmState.isNoOneAround.value = true
    const wrapper = mountComponent()
    expect(wrapper.findComponent(InviteCtaShareDialog).props('trigger')).toBe(true)
  })

  it('renders map view with OsmPoiMap', () => {
    const wrapper = mountComponent()
    expect(wrapper.find('.osm-poi-map').exists()).toBe(true)
  })

  it('uses the photo marker for profiles when the viewer has a face photo', () => {
    ownerProfileState.profile.hasFace = true
    const resolve = mountComponent().findComponent({ name: 'OsmPoiMap' }).props('iconResolver')
    expect(resolve({ kind: 'profile', id: 'other' })).toBe(renderProfileMarkerHtml)
  })

  it('uses the hidden-photo marker for other profiles when the viewer has no face photo', () => {
    ownerProfileState.profile.hasFace = false
    const resolve = mountComponent().findComponent({ name: 'OsmPoiMap' }).props('iconResolver')
    expect(resolve({ kind: 'profile', id: 'other' })).toBe(renderHiddenProfileMarkerHtml)
    expect(resolve({ kind: 'profile', id: 'me' })).toBe(renderProfileMarkerHtml)
    ownerProfileState.profile.hasFace = true
  })

  it('renders SearchBar', () => {
    const wrapper = mountComponent()
    expect(wrapper.find('.search-bar').exists()).toBe(true)
  })

  it('offers the layer control as a map tool that drives the selected layers', async () => {
    const wrapper = mountComponent()
    const control = wrapper.find('.map-view').findComponent({ name: 'MapLayerControl' })

    control.vm.$emit('update:modelValue', ['post'])
    await nextTick()

    expect(useFindProfileStore().selectedLayers).toEqual(['post'])
    expect(control.props('modelValue')).toEqual(['post'])
  })

  it('renders map when viewer profile has location coords', () => {
    vmState.viewerProfile.value = {
      isSocialActive: true,
      location: { country: 'HU', cityName: 'Budapest', lat: 47.5, lon: 19.0 },
    }
    const wrapper = mountComponent()
    expect(wrapper.find('.map-view').exists()).toBe(true)
    const map = wrapper.findComponent({ name: 'OsmPoiMap' })
    expect(map.props('initialCenter')).toEqual([47.5, 19.0])
  })

  it('mounts the map with MAP_DEFAULT_CENTER when viewer profile lacks lat/lon', () => {
    vmState.viewerProfile.value = {
      isSocialActive: true,
      location: { country: 'HU', cityName: 'Budapest', lat: null, lon: null },
    }
    const wrapper = mountComponent()
    const map = wrapper.findComponent({ name: 'OsmPoiMap' })
    expect(map.exists()).toBe(true)
    expect(map.props('initialCenter')).toEqual(MAP_DEFAULT_CENTER)
  })

  it('does not mount the map until viewerProfile has loaded', () => {
    vmState.viewerProfile.value = null as unknown as Record<string, any>
    const wrapper = mountComponent()
    expect(wrapper.findComponent({ name: 'OsmPoiMap' }).exists()).toBe(false)
  })

  it('shows MapPlaceholder and hides it after OsmPoiMap emits map:ready', async () => {
    const wrapper = mountComponent()
    expect(wrapper.find('.map-placeholder-stub').exists()).toBe(true)

    wrapper.findComponent({ name: 'OsmPoiMap' }).vm.$emit('map:ready', {})
    await nextTick()

    expect(wrapper.find('.map-placeholder-stub').exists()).toBe(false)
  })

  it('passes contentStore.feedItems to NearbyFeatures', () => {
    mockFeedItems.value = [
      {
        id: 'post-1',
        kind: 'post',
        content: 'Test post',
        location: { country: 'HU', cityName: 'Budapest', lat: 47.5, lon: 19.0 },
        postedBy: { id: 'p1', publicName: 'Author', profileImages: [] } as any,
        createdAt: new Date(),
        isOwn: false,
      },
    ]
    const wrapper = mountComponent()
    const nearby = wrapper.findComponent({ name: 'NearbyFeatures' })
    expect(nearby.exists()).toBe(true)
    expect(nearby.props('items')).toHaveLength(1)
    expect(nearby.props('items')[0].id).toBe('post-1')
  })

  it('navigates to post route when NearbyFeatures emits item:select with kind=post', async () => {
    const wrapper = mountComponent()
    const nearby = wrapper.findComponent({ name: 'NearbyFeatures' })
    nearby.vm.$emit('item:select', { id: 'post-42', kind: 'post' })
    await nextTick()
    expect(mockPush).toHaveBeenCalledWith({
      name: 'PublicPost',
      params: { postId: 'post-42' },
    })
  })

  it('pulses the map marker when an item with a location is selected from NearbyFeatures', async () => {
    const wrapper = mountComponent()
    const nearby = wrapper.findComponent({ name: 'NearbyFeatures' })
    await nearby.vm.$emit('item:select', {
      id: 'post-42',
      kind: 'post',
      location: { lat: 47.5, lon: 19.0 },
    })
    await nextTick()

    const map = wrapper.findComponent({ name: 'OsmPoiMap' })
    expect(map.props('highlightedLocation')).toEqual([47.5, 19.0])
    expect(map.props('pulsePoi')).toEqual({ id: 'post-42', point: { lat: 47.5, lon: 19.0 } })
  })

  it('navigates by kind when an item is selected from NearbyFeatures', async () => {
    mockFeedItems.value = [
      {
        id: 'e1',
        kind: 'event',
        content: 'a',
        postedBy: { id: 'p', publicName: 'P', profileImages: [] } as any,
        createdAt: new Date(),
        isOwn: false,
      },
    ]
    const wrapper = mountComponent()
    const nearby = wrapper.findComponent({ name: 'NearbyFeatures' })
    await nearby.vm.$emit('item:select', mockFeedItems.value[0])
    expect(mockPush).toHaveBeenCalledWith({ name: 'PublicEvent', params: { eventId: 'e1' } })
  })

  it('navigates to community route when NearbyFeatures emits item:select with kind=community', async () => {
    const wrapper = mountComponent()
    const nearby = wrapper.findComponent({ name: 'NearbyFeatures' })
    await nearby.vm.$emit('item:select', {
      id: 'c1',
      kind: 'community',
      content: 'a',
      postedBy: { id: 'p', publicName: 'P', profileImages: [] } as any,
      createdAt: new Date(),
      isOwn: false,
    })
    expect(mockPush).toHaveBeenCalledWith({
      name: 'PublicCommunity',
      params: { communityId: 'c1' },
    })
  })

  it('recenters the map (highlightedLocation) when an item with a valid location is selected', async () => {
    const wrapper = mountComponent()
    const nearby = wrapper.findComponent({ name: 'NearbyFeatures' })
    await nearby.vm.$emit('item:select', {
      id: 'e1',
      kind: 'event',
      content: 'a',
      postedBy: { id: 'p', publicName: 'P', profileImages: [] } as any,
      createdAt: new Date(),
      isOwn: false,
      location: { lat: 51.5, lon: -0.1, country: 'GB', cityName: 'London' } as any,
    })
    await nextTick()
    const map = wrapper.findComponent({ name: 'OsmPoiMap' })
    expect(map.props('highlightedLocation')).toEqual([51.5, -0.1])
  })

  describe('restoring the zoom when the detail closes', () => {
    const item = { id: 'p1', kind: 'post', location: { lat: 47.5, lon: 19.0 } }

    function setup(zoom: number) {
      const store = useFindProfileStore()
      store.lastMapZoom = zoom
      const wrapper = mountComponent()
      return { store, wrapper }
    }

    function pickNearby(wrapper: ReturnType<typeof mountComponent>) {
      wrapper.findComponent({ name: 'NearbyFeatures' }).vm.$emit('item:select', item)
    }

    async function setDetail(id: string | null) {
      mockDetail.value = id ? { type: 'profile', id } : null
      await nextTick()
    }

    it('restores the zoom from before a nearby item was picked, once', async () => {
      const { store, wrapper } = setup(7)
      pickNearby(wrapper)
      await setDetail('p1')
      store.lastMapZoom = SEARCH_FOCUS_ZOOM
      expect(mockZoomTo).not.toHaveBeenCalled()

      await setDetail(null)
      expect(mockZoomTo).toHaveBeenCalledExactlyOnceWith(7)

      await setDetail('p2')
      await setDetail(null)
      expect(mockZoomTo).toHaveBeenCalledOnce()
    })

    it.each(['profile', 'post', 'event', 'community'])(
      'restores the zoom after a %s was picked in search',
      async (kind) => {
        const { store, wrapper } = setup(7)
        const search = wrapper.findComponent({ name: 'SearchBar' })
        search.vm.$emit('location:set', { lat: 47.5, lon: 19.0 })
        search.vm.$emit(`${kind}:select`, { id: 'p1' })
        await setDetail('p1')
        store.lastMapZoom = SEARCH_FOCUS_ZOOM
        await setDetail(null)
        expect(mockZoomTo).toHaveBeenCalledExactlyOnceWith(7)
      }
    )

    it('keeps the first zoom when another item is picked while the detail is open', async () => {
      const { store, wrapper } = setup(7)
      pickNearby(wrapper)
      await setDetail('p1')
      store.lastMapZoom = SEARCH_FOCUS_ZOOM
      pickNearby(wrapper)
      await setDetail('p2')
      await setDetail(null)
      expect(mockZoomTo).toHaveBeenCalledExactlyOnceWith(7)
    })

    it('restores when the detail closes before the map has arrived', async () => {
      const { wrapper } = setup(7)
      pickNearby(wrapper)
      await setDetail('p1')
      await setDetail(null)
      expect(mockZoomTo).toHaveBeenCalledExactlyOnceWith(7)
    })

    it('leaves the zoom alone when the user changed it while the detail was open', async () => {
      const { store, wrapper } = setup(7)
      pickNearby(wrapper)
      await setDetail('p1')
      store.lastMapZoom = SEARCH_FOCUS_ZOOM + 1
      await setDetail(null)
      expect(mockZoomTo).not.toHaveBeenCalled()
    })

    it('does not restore after a marker click or a place search', async () => {
      const { store, wrapper } = setup(7)
      wrapper
        .findComponent({ name: 'SearchBar' })
        .vm.$emit('location:set', { lat: 47.5, lon: 19.0 })
      store.lastMapZoom = SEARCH_FOCUS_ZOOM
      wrapper.findComponent({ name: 'OsmPoiMap' }).vm.$emit('item:select', 'p1')
      await setDetail('p1')
      await setDetail(null)
      expect(mockZoomTo).not.toHaveBeenCalled()
    })
  })

  describe('onboarding redirect', () => {
    beforeEach(() => {
      ownerProfileState.profile.isOnboarded = true
    })

    it('replaces the browse history entry with Onboarding for a profile not yet onboarded', async () => {
      ownerProfileState.profile.isOnboarded = false
      mountComponent()
      await vi.waitFor(() => expect(mockReplace).toHaveBeenCalledWith({ name: 'Onboarding' }))

      // A pushed entry would leave /browse behind /onboarding: the back button
      // would land on it and bounce into a fresh wizard.
      expect(mockPush).not.toHaveBeenCalledWith({ name: 'Onboarding' })
      ownerProfileState.profile.isOnboarded = true
    })

    it('stays on browse for an onboarded profile', async () => {
      mountComponent()
      await nextTick()
      await nextTick()

      expect(mockReplace).not.toHaveBeenCalledWith({ name: 'Onboarding' })
      expect(mockPush).not.toHaveBeenCalledWith({ name: 'Onboarding' })
    })
  })

  describe('browse grid', () => {
    const bounds = { south: 47, north: 48, west: 18.5, east: 19.5 }
    const profileItem = {
      kind: 'profile',
      distanceKm: 1.2,
      profile: { id: 'p1', location: { country: 'HU', lat: 47.6, lon: 19.1 } },
    }

    it('shows the grid button with the number of map items in view', async () => {
      const store = useFindProfileStore()
      store.lastMapBounds = bounds
      store.lastMapZoom = BROWSE_GRID_MIN_ZOOM
      store.clusterFeatures = [
        { type: 'cluster', id: 1, lat: 47.5, lon: 19, count: 4, expansionZoom: 9 },
        {
          type: 'point',
          kind: 'profile',
          id: 'x',
          lat: 47.2,
          lon: 19,
          publicName: 'X',
          image: null,
          highlighted: false,
        },
        {
          type: 'point',
          kind: 'profile',
          id: 'y',
          lat: 46,
          lon: 19,
          publicName: 'Y',
          image: null,
          highlighted: false,
        },
      ] as any
      const wrapper = mountComponent()
      await nextTick()

      expect(wrapper.findComponent({ name: 'BrowseGridChip' }).props('count')).toBe(5)
    })

    it('closes the grid when the map zooms out below the minimum zoom', async () => {
      mockGridOpen.value = true
      const store = useFindProfileStore()
      store.lastMapZoom = BROWSE_GRID_MIN_ZOOM
      mountComponent()
      await nextTick()
      mockReplace.mockClear()

      store.lastMapZoom = BROWSE_GRID_MIN_ZOOM - 1
      await nextTick()

      expect(mockReplace).toHaveBeenCalledWith({ name: 'Browse' })
    })

    it('keeps the grid open while the map stays at or above the minimum zoom', async () => {
      mockGridOpen.value = true
      const store = useFindProfileStore()
      store.lastMapZoom = BROWSE_GRID_MIN_ZOOM
      mountComponent()
      await nextTick()
      mockReplace.mockClear()

      store.lastMapZoom = BROWSE_GRID_MIN_ZOOM + 1
      await nextTick()

      expect(mockReplace).not.toHaveBeenCalledWith({ name: 'Browse' })
    })

    it('does nothing on zooming out while the grid is closed', async () => {
      const store = useFindProfileStore()
      store.lastMapZoom = BROWSE_GRID_MIN_ZOOM
      mountComponent()
      await nextTick()
      mockReplace.mockClear()

      store.lastMapZoom = BROWSE_GRID_MIN_ZOOM - 1
      await nextTick()

      expect(mockReplace).not.toHaveBeenCalledWith({ name: 'Browse' })
    })

    it('hides the grid button below the minimum zoom', async () => {
      const store = useFindProfileStore()
      store.lastMapBounds = bounds
      store.lastMapZoom = BROWSE_GRID_MIN_ZOOM - 1
      const wrapper = mountComponent()
      await nextTick()

      expect(wrapper.find('.grid-chip-stub').exists()).toBe(false)
    })

    it('opens the grid from the grid button with the current tags and area', async () => {
      useFindProfileStore().lastMapZoom = BROWSE_GRID_MIN_ZOOM
      const wrapper = mountComponent()
      await nextTick()
      await wrapper.find('.grid-chip-stub').trigger('click')

      expect(mockPush).toHaveBeenCalledWith(mockGridRoute)
    })

    it('opens the grid when a cluster that does not split any further is clicked', async () => {
      const wrapper = mountComponent()
      await wrapper.findComponent({ name: 'OsmPoiMap' }).vm.$emit('cluster:max-zoom')

      expect(mockPush).toHaveBeenCalledWith(mockGridRoute)
    })

    it('leaves an open grid as it is on a max-zoom cluster click', async () => {
      mockGridOpen.value = true
      const wrapper = mountComponent()
      await wrapper.findComponent({ name: 'OsmPoiMap' }).vm.$emit('cluster:max-zoom')

      expect(mockPush).not.toHaveBeenCalledWith(mockGridRoute)
    })

    it('shows the grid panel instead of the button and nearby strip on the grid route', () => {
      mockGridOpen.value = true
      const wrapper = mountComponent()

      expect(wrapper.find('.grid-panel-stub').exists()).toBe(true)
      expect(wrapper.find('.grid-chip-stub').exists()).toBe(false)
      expect(wrapper.find('.nearby-features-stub').exists()).toBe(false)
    })

    it('loads the grid for the current map bounds and filters while open', async () => {
      mockGridOpen.value = true
      useFindProfileStore().lastMapBounds = bounds
      mountComponent()
      await nextTick()

      expect(gridStoreMock.load).toHaveBeenCalledWith({
        bounds,
        tagIds: [],
        kinds: ['profile', 'post', 'event', 'community'],
      })
    })

    it('does not load the grid while it is closed', async () => {
      useFindProfileStore().lastMapBounds = bounds
      mountComponent()
      await nextTick()

      expect(gridStoreMock.load).not.toHaveBeenCalled()
    })

    const gridQuery = { tags: 't1', bbox: '19.0000,47.0000,20.0000,48.0000' }

    it('opens a selected grid item as a detail over the grid, keeping the grid query', async () => {
      mockGridOpen.value = true
      mockRouteQuery.value = gridQuery
      const wrapper = mountComponent()
      await wrapper.findComponent({ name: 'BrowseGridPanel' }).vm.$emit('select', profileItem)

      expect(mockPush).toHaveBeenCalledWith({
        name: 'GridProfile',
        params: { profileId: 'p1' },
        query: gridQuery,
      })
    })

    it('opens map selections over the grid while the grid is open', async () => {
      mockGridOpen.value = true
      mockRouteQuery.value = gridQuery
      const wrapper = mountComponent()
      await wrapper.findComponent({ name: 'SearchBar' }).vm.$emit('profile:select', { id: 'p9' })

      expect(mockPush).toHaveBeenCalledWith({
        name: 'GridProfile',
        params: { profileId: 'p9' },
        query: gridQuery,
      })
    })

    it('closing a detail over the grid returns to the grid with its tags and area', async () => {
      mockGridOpen.value = true
      mockDetail.value = { type: 'profile', id: 'p1' }
      mockRouteQuery.value = gridQuery
      mockPanelOpen.value = true
      mountComponent()
      await nextTick()

      mockPanelOpen.value = false
      await nextTick()

      expect(mockReplace).toHaveBeenCalledWith({ name: 'BrowseGrid', query: gridQuery })
    })

    it('on phones, "show on map" centres the item and closes the grid', async () => {
      mockGridOpen.value = true
      const wrapper = mountComponent()
      await wrapper.findComponent({ name: 'BrowseGridPanel' }).vm.$emit('locate', profileItem)
      await nextTick()

      expect(wrapper.findComponent({ name: 'OsmPoiMap' }).props('highlightedLocation')).toEqual([
        47.6, 19.1,
      ])
      expect(mockReplace).toHaveBeenCalledWith({ name: 'Browse' })
    })

    it('on desktop, "show on map" centres the item and keeps the grid open', async () => {
      mockGridOpen.value = true
      mockIsMdUp.value = true
      const wrapper = mountComponent()
      await wrapper.findComponent({ name: 'BrowseGridPanel' }).vm.$emit('locate', profileItem)
      await nextTick()

      expect(wrapper.findComponent({ name: 'OsmPoiMap' }).props('highlightedLocation')).toEqual([
        47.6, 19.1,
      ])
      expect(mockReplace).not.toHaveBeenCalled()
      expect(mockBack).not.toHaveBeenCalled()
    })

    it('steps back to the map when the grid was opened from it', async () => {
      mockGridOpen.value = true
      window.history.replaceState({ back: '/browse' }, '')
      const wrapper = mountComponent()
      await wrapper.findComponent({ name: 'BrowseGridPanel' }).vm.$emit('close')

      expect(mockBack).toHaveBeenCalled()
      expect(mockReplace).not.toHaveBeenCalled()
      window.history.replaceState(null, '')
    })

    it('replaces a deep-linked grid with the map on close', async () => {
      mockGridOpen.value = true
      const wrapper = mountComponent()
      await wrapper.findComponent({ name: 'BrowseGridPanel' }).vm.$emit('close')

      expect(mockReplace).toHaveBeenCalledWith({ name: 'Browse' })
    })

    it('names the area from the map bounds while the grid is open', async () => {
      mockGridOpen.value = true
      mockAreaName.value = 'Szentendre'
      const wrapper = mountComponent()

      expect(wrapper.findComponent({ name: 'BrowseGridPanel' }).props('areaName')).toBe(
        'Szentendre'
      )
      const [boundsRef, enabledRef] = mockUseAreaName.mock.calls.at(-1)! as any[]
      expect(enabledRef.value).toBe(true)
      expect(boundsRef.value).toBeNull()
    })

    it('fits the map to a picked place that has an extent', async () => {
      mockGridOpen.value = true
      const wrapper = mountComponent()
      const bounds = { south: 47.35, north: 47.61, west: 18.93, east: 19.33 }
      await wrapper.findComponent({ name: 'BrowseGridPanel' }).vm.$emit('place:select', {
        name: 'Budapest',
        country: 'HU',
        lat: 47.5,
        lon: 19.04,
        bounds,
      })
      await nextTick()

      expect(wrapper.findComponent({ name: 'OsmPoiMap' }).props('focusBounds')).toEqual(bounds)
    })

    it('flies to a picked place without an extent', async () => {
      mockGridOpen.value = true
      const wrapper = mountComponent()
      await wrapper
        .findComponent({ name: 'BrowseGridPanel' })
        .vm.$emit('place:select', { name: 'Pomáz', country: 'HU', lat: 47.64, lon: 19.02 })
      await nextTick()

      const map = wrapper.findComponent({ name: 'OsmPoiMap' })
      expect(map.props('highlightedLocation')).toEqual([47.64, 19.02])
      expect(map.props('focusBounds')).toBeNull()
    })

    it('on desktop, hovering a card emphasises its pin until the pointer leaves', async () => {
      mockGridOpen.value = true
      mockIsMdUp.value = true
      const wrapper = mountComponent()
      const panel = wrapper.findComponent({ name: 'BrowseGridPanel' })
      const map = () => wrapper.findComponent({ name: 'OsmPoiMap' })

      await panel.vm.$emit('hover', profileItem)
      expect(map().props('emphasizedPoi')).toEqual({ id: 'p1', point: { lat: 47.6, lon: 19.1 } })

      await panel.vm.$emit('hover', null)
      expect(map().props('emphasizedPoi')).toBeNull()
    })

    it('on phones, card hover does not emphasise pins', async () => {
      mockGridOpen.value = true
      const wrapper = mountComponent()
      await wrapper.findComponent({ name: 'BrowseGridPanel' }).vm.$emit('hover', profileItem)

      expect(wrapper.findComponent({ name: 'OsmPoiMap' }).props('emphasizedPoi')).toBeNull()
    })

    it('clears the emphasis when the grid closes', async () => {
      mockGridOpen.value = true
      mockIsMdUp.value = true
      const wrapper = mountComponent()
      await wrapper.findComponent({ name: 'BrowseGridPanel' }).vm.$emit('hover', profileItem)

      mockGridOpen.value = false
      await nextTick()

      expect(wrapper.findComponent({ name: 'OsmPoiMap' }).props('emphasizedPoi')).toBeNull()
    })

    it('"show on map" pulses the item\'s pin', async () => {
      mockGridOpen.value = true
      mockIsMdUp.value = true
      const wrapper = mountComponent()
      await wrapper.findComponent({ name: 'BrowseGridPanel' }).vm.$emit('locate', profileItem)
      await nextTick()

      expect(wrapper.findComponent({ name: 'OsmPoiMap' }).props('pulsePoi')).toEqual({
        id: 'p1',
        point: { lat: 47.6, lon: 19.1 },
      })
    })

    it('syncs the grid URL with the map bounds and shared tags', async () => {
      const wrapper = mountComponent()
      const opts = mockUseGridUrlSync.mock.calls.at(-1)![0]
      const tag = { id: 't1', name: 'hiking', slug: 'hiking' }

      opts.setTags([tag])
      expect(mockSetTags).toHaveBeenCalledWith([tag])

      const bounds = { south: 47.35, north: 47.61, west: 18.93, east: 19.33 }
      opts.fitBounds(bounds)
      await nextTick()
      expect(wrapper.findComponent({ name: 'OsmPoiMap' }).props('focusBounds')).toEqual(bounds)
    })

    it('toggles tags in the shared search filter', async () => {
      mockGridOpen.value = true
      const wrapper = mountComponent()
      const tag = { id: 't1', name: 'hiking', slug: 'hiking' }
      await wrapper.findComponent({ name: 'BrowseGridPanel' }).vm.$emit('tag:remove', tag)

      expect(mockToggleTag).toHaveBeenCalledWith(tag)
    })
  })
  describe('match queue', () => {
    const viewer = (isDatingActive: boolean) => ({
      isDatingActive,
      location: { country: 'HU', cityName: 'Budapest', lat: 47.5, lon: 19.0 },
    })

    it('covers the map, which cannot be reached behind it', () => {
      mockRouteName.value = 'MatchQueue'
      vmState.viewerProfile.value = viewer(true)
      const wrapper = mountComponent()

      expect(wrapper.find('.match-queue-stub').exists()).toBe(true)
      expect(wrapper.find('.nearby-features-stub').exists()).toBe(false)
      expect(wrapper.find('.grid-chip-stub').exists()).toBe(false)
      expect(wrapper.find('main').attributes('inert')).toBeDefined()
      expect(wrapper.find('.search-bar-wrapper').attributes('inert')).toBeDefined()
      expect(mockReplace).not.toHaveBeenCalled()
    })

    it('is not there on other routes', () => {
      vmState.viewerProfile.value = viewer(true)
      const wrapper = mountComponent()

      expect(wrapper.find('.match-queue-stub').exists()).toBe(false)
      expect(wrapper.find('main').attributes('inert')).toBeUndefined()
    })

    it('goes to the dating settings when dating is off, once the profile has loaded', async () => {
      mockRouteName.value = 'MatchQueue'
      vmState.viewerProfile.value = null as unknown as Record<string, any>
      const wrapper = mountComponent()
      await nextTick()
      expect(mockReplace).not.toHaveBeenCalled()
      expect(wrapper.find('.match-queue-stub').exists()).toBe(false)

      vmState.viewerProfile.value = viewer(false)
      await nextTick()

      expect(mockReplace).toHaveBeenCalledWith({ name: 'MeDating' })
      expect(wrapper.find('.match-queue-stub').exists()).toBe(false)
    })

    it('leaves people with dating off alone on other routes', async () => {
      vmState.viewerProfile.value = viewer(false)
      mountComponent()
      await nextTick()

      expect(mockReplace).not.toHaveBeenCalled()
    })

    it('closes to the map', async () => {
      mockRouteName.value = 'MatchQueue'
      vmState.viewerProfile.value = viewer(true)
      const wrapper = mountComponent()
      await wrapper.findComponent({ name: 'MatchQueuePanel' }).vm.$emit('close')

      expect(mockReplace).toHaveBeenCalledWith({ name: 'Browse' })
    })

    it('opens from the button beside inbox and profile', async () => {
      const wrapper = mountComponent()
      await wrapper.findComponent({ name: 'OwnerDrawerControls' }).vm.$emit('open:matches')

      expect(mockPush).toHaveBeenCalledWith({ name: 'MatchQueue' })
    })

    it.each([
      ['the map', '/browse'],
      ['the grid', '/browse/grid?tags=t1'],
    ])('steps back to %s when it was opened from there', async (_from, back) => {
      mockRouteName.value = 'MatchQueue'
      vmState.viewerProfile.value = viewer(true)
      window.history.replaceState({ back }, '')
      const wrapper = mountComponent()
      await wrapper.findComponent({ name: 'MatchQueuePanel' }).vm.$emit('close')

      expect(mockBack).toHaveBeenCalledOnce()
      expect(mockReplace).not.toHaveBeenCalled()
      window.history.replaceState(null, '')
    })

    it('"Browse the map" steps back to the map when it was opened from there', async () => {
      mockRouteName.value = 'MatchQueue'
      vmState.viewerProfile.value = viewer(true)
      window.history.replaceState({ back: '/browse' }, '')
      const wrapper = mountComponent()
      await wrapper.findComponent({ name: 'MatchQueuePanel' }).vm.$emit('browse-map')

      expect(mockBack).toHaveBeenCalledOnce()
      expect(mockReplace).not.toHaveBeenCalled()
      window.history.replaceState(null, '')
    })

    it('"Browse the map" goes to the map when it was opened from the grid', async () => {
      mockRouteName.value = 'MatchQueue'
      vmState.viewerProfile.value = viewer(true)
      window.history.replaceState({ back: '/browse/grid?tags=t1' }, '')
      const wrapper = mountComponent()
      await wrapper.findComponent({ name: 'MatchQueuePanel' }).vm.$emit('browse-map')

      expect(mockReplace).toHaveBeenCalledWith({ name: 'Browse' })
      expect(mockBack).not.toHaveBeenCalled()
      window.history.replaceState(null, '')
    })

    it.each([
      ['Inbox', 1],
      ['Conversation', 1],
      ['Me', 1],
      ['MeDating', 1],
      ['PublicProfile', 0],
      ['PublicPost', 0],
      ['BrowseGrid', 0],
    ])('coming back from %s checks for new people %i times', async (name, times) => {
      const refresh = vi.spyOn(useMatchQueueStore(), 'refreshStatus').mockResolvedValue()
      vmState.viewerProfile.value = viewer(true)
      mountComponent()
      mockRouteName.value = name
      await nextTick()
      expect(refresh).not.toHaveBeenCalled()

      mockRouteName.value = 'Browse'
      await nextTick()

      expect(refresh).toHaveBeenCalledTimes(times)
    })

    it('checks for new people each time the shell activates', async () => {
      const refresh = vi.spyOn(useMatchQueueStore(), 'refreshStatus').mockResolvedValue()
      vmState.viewerProfile.value = viewer(true)
      const visible = ref(true)
      mountComponent(
        defineComponent(
          () => () => h(KeepAlive, null, () => (visible.value ? h(BrowseProfiles) : null))
        )
      )
      expect(refresh).toHaveBeenCalledTimes(1)

      visible.value = false
      await nextTick()
      visible.value = true
      await nextTick()

      expect(refresh).toHaveBeenCalledTimes(2)
    })

    it('checks again when the profile loads and when dating is switched on or off', async () => {
      const refresh = vi.spyOn(useMatchQueueStore(), 'refreshStatus').mockResolvedValue()
      vmState.viewerProfile.value = null as unknown as Record<string, any>
      mountComponent()
      expect(refresh).not.toHaveBeenCalled()

      for (const [calls, isDatingActive] of [true, false, true].entries()) {
        vmState.viewerProfile.value = viewer(isDatingActive)
        await nextTick()
        expect(refresh).toHaveBeenCalledTimes(calls + 1)
      }
    })
  })
})
