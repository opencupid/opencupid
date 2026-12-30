import { vi, describe, it, expect, beforeEach, afterAll } from 'vitest'
import { defineComponent, h, nextTick, ref } from 'vue'

// jsdom does not provide ResizeObserver — stub it so createLeafletMap() can
// call `new ResizeObserver(cb)` / `.observe()` / `.disconnect()` without error.
// Store callbacks so tests can trigger resize events.
const resizeObserverCallbacks: Array<() => void> = []
const ResizeObserverStub = vi.fn(function (cb: () => void) {
  resizeObserverCallbacks.push(cb)
  return { observe: vi.fn(), unobserve: vi.fn(), disconnect: vi.fn() }
})
vi.stubGlobal('ResizeObserver', ResizeObserverStub)

// jsdom lacks matchMedia; stub it because supportsHover() consults it during
// marker creation to detect hover-capable devices. Use matches: true so
// desktop-hover popup behavior is exercised by these tests.
Object.defineProperty(window, 'matchMedia', {
  configurable: true,
  writable: true,
  value: vi.fn((query: string) => ({
    matches: true,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  })),
})

afterAll(() => vi.unstubAllGlobals())

// Track created markers and their icons
const createdMarkers: { latLng: [number, number]; opts: any; icon?: any }[] = []

// Mock leaflet before imports
vi.mock('leaflet', () => {
  const divIcon = vi.fn((opts: any) => ({ _type: 'divIcon', ...opts }))

  const markerProto = {
    bindPopup: vi.fn().mockReturnThis(),
    on: vi.fn().mockReturnThis(),
    addTo: vi.fn().mockReturnThis(),
    openPopup: vi.fn().mockReturnThis(),
    setIcon: vi.fn(function (this: any, icon: any) {
      this._icon = icon
      return this
    }),
    setLatLng: vi.fn().mockReturnThis(),
    getLatLng: vi.fn(() => ({ lat: 47, lng: 19, distanceTo: vi.fn(() => 0) })),
    _icon: null as any,
  }

  /** Each marker gets its own `on` spy so we can extract per-marker handlers. */
  const marker = vi.fn((latLng: [number, number], opts: any) => {
    const perMarkerOn = vi.fn().mockReturnThis()
    const el = document.createElement('div')
    const m = { ...markerProto, on: perMarkerOn, _icon: opts?.icon, getElement: () => el }
    createdMarkers.push({ latLng, opts, icon: opts?.icon })
    return m
  })

  const layerGroupProto = {
    addTo: vi.fn().mockReturnThis(),
    clearLayers: vi.fn(),
    addLayer: vi.fn(),
    removeLayer: vi.fn(),
  }
  const layerGroup = vi.fn(() => ({ ...layerGroupProto }))

  const latLng = vi.fn((lat: number, lng: number) => ({ lat, lng }))
  const latLngBounds = vi.fn(() => ({
    contains: vi.fn((latlng: { lat?: number }) => latlng?.lat === 47),
  }))
  const point = vi.fn((x: number, y: number) => ({ x, y }))

  const mapProto = {
    setView: vi.fn().mockReturnThis(),
    flyTo: vi.fn().mockReturnThis(),
    fitBounds: vi.fn().mockReturnThis(),
    flyToBounds: vi.fn().mockReturnThis(),

    getZoom: vi.fn(() => 10),
    getSize: vi.fn(() => ({ x: 1000, y: 800 })),
    getBounds: vi.fn(() => ({
      getSouth: () => 45.0,
      getNorth: () => 48.0,
      getWest: () => 16.0,
      getEast: () => 23.0,
    })),
    invalidateSize: vi.fn().mockReturnThis(),
    getCenter: vi.fn(() => ({ lat: 47, lng: 19 })),
    // 1° = 1000 px, so a few metres of offset is measurable.
    latLngToContainerPoint: vi.fn(([lat, lng]: [number, number]) => ({
      x: lng * 1000,
      y: lat * 1000,
      distanceTo(o: { x: number; y: number }) {
        return Math.hypot(this.x - o.x, this.y - o.y)
      },
    })),
    latLngToLayerPoint: vi.fn((latlng: { lat: number; lng: number }) => ({
      x: latlng.lng * 10,
      y: latlng.lat * 10,
    })),
    layerPointToLatLng: vi.fn((p: { x: number; y: number }) => ({
      lat: p.y / 10,
      lng: p.x / 10,
    })),
    on: vi.fn().mockReturnThis(),
    once: vi.fn(function (this: any, _event: string, cb: () => void) {
      cb()
      return this
    }),
    off: vi.fn().mockReturnThis(),
    remove: vi.fn(),
    addLayer: vi.fn(),
    createPane: vi.fn(() => document.createElement('div')),
    closePopup: vi.fn().mockReturnThis(),
    zoomIn: vi.fn().mockReturnThis(),
    zoomOut: vi.fn().mockReturnThis(),
  }
  const mapFn = vi.fn(() => ({ ...mapProto }))

  const tileLayerProto = {
    addTo: vi.fn().mockReturnThis(),
    once: vi.fn(function (this: any, _event: string, cb: () => void) {
      cb()
      return this
    }),
    setUrl: vi.fn(),
  }
  const tileLayer = vi.fn(() => ({ ...tileLayerProto }))

  const DomEvent = {
    on: vi.fn(),
    off: vi.fn(),
    stopPropagation: vi.fn((e: any) => e?.stopPropagation?.()),
  }

  const Browser = { touch: false, mobile: false }

  return {
    default: {
      map: mapFn,
      marker,
      divIcon,
      layerGroup,
      latLng,
      latLngBounds,
      point,
      tileLayer,
      DomEvent,
      Browser,
    },
    Map: mapFn,
    Marker: marker,
    map: mapFn,
    marker,
    divIcon,
    layerGroup,
    latLng,
    latLngBounds,
    point,
    tileLayer,
    DomEvent,
    Browser,
  }
})

vi.mock('@/lib/i18n', () => ({
  useI18n: () => ({ t: (k: string) => k, locale: ref('en') }),
}))

vi.mock('@/assets/icons/interface/target-2.svg', async () => {
  const { defineComponent, h } = await import('vue')
  return { default: defineComponent({ render: () => h('svg') }) }
})

// Mock blurhash (canvas unavailable in jsdom)
const colorMode = ref<'light' | 'dark'>('light')
vi.mock('@/features/app/composables/useAppColorMode', () => ({
  useAppColorMode: () => colorMode,
}))

vi.mock('@/features/images/composables/useBlurhashDataUrl', () => ({
  blurhashToDataUrl: (hash: string) => `data:image/png;blurhash=${hash}`,
}))

import { mount, flushPromises } from '@vue/test-utils'
import OsmPoiMap from '../OsmPoiMap.vue'
import { POI_ICON_SIZE, MAP_MAX_ZOOM } from '../../utils/mapUtils'
import { MAP_DEFAULT_ZOOM } from '@shared/maps'
import type { MapCluster, MapPoi } from '../../types/map.types'
import L from 'leaflet'

const DummyPopup = defineComponent({
  props: ['item'],
  render() {
    return h('div', `popup-${this.item?.id}`)
  },
})

const DummyIcon = (props: {
  image?: { url?: string; blurhash?: string | null }
  isHighlighted?: boolean
}) => {
  const url = props.image?.url ?? ''
  const cls = props.isHighlighted ? 'poi-avatar highlighted' : 'poi-avatar'
  return `<img src="${url}" class="${cls}"/>`
}

function makeImage(url: string, blurhash?: string) {
  return { url, blurhash: blurhash ?? null }
}

function makePoi(overrides: Partial<MapPoi> & { id: string; lat: number; lon: number }): MapPoi {
  return {
    type: 'point',
    kind: 'profile',
    publicName: '',
    image: null,
    highlighted: false,
    ...overrides,
  } as MapPoi
}

const items: MapPoi[] = [
  makePoi({
    id: '1',
    lat: 47.5,
    lon: 19.0,
    publicName: 'Alice',
    image: makeImage('https://img/alice.jpg'),
  }),
  makePoi({
    id: '2',
    lat: 48.2,
    lon: 16.3,
    publicName: 'Bob',
    image: makeImage('https://img/bob.jpg'),
  }),
  makePoi({
    id: '3',
    lat: 46.0,
    lon: 18.0,
    publicName: 'Carol',
    image: makeImage('https://img/carol.jpg'),
  }),
]

async function mountMap(props: Partial<Record<string, any>> = {}) {
  const testItems = props.items ?? items
  delete props.items
  const testClusters = props.clusters
  delete props.clusters

  const wrapper = mount(OsmPoiMap as any, {
    props: {
      items: [],
      iconResolver: () => DummyIcon,
      popupResolver: () => DummyPopup,
      initialCenter: [47.0, 19.0] as [number, number],
      ...props,
    },
    attachTo: document.body,
  })

  // Simulate real app flow: items/clusters arrive after mount via reactive update
  await wrapper.setProps({ items: testItems })
  if (testClusters) {
    await wrapper.setProps({ clusters: testClusters })
  }
  return wrapper
}

beforeEach(() => {
  createdMarkers.length = 0
  resizeObserverCallbacks.length = 0
  vi.clearAllMocks()
})

describe('OsmPoiMap', () => {
  it('creates markers for items with images using iconResolver', async () => {
    await mountMap()
    await flushPromises()

    expect(L.marker).toHaveBeenCalledTimes(3)

    const calls = (L.marker as any).mock.calls

    // All items have images → rendered via iconResolver
    expect(calls[0][1].icon.className).toBe('poi-avatar-icon')
    expect(calls[1][1].icon.className).toBe('poi-avatar-icon')
    expect(calls[2][1].icon.className).toBe('poi-avatar-icon')
  })

  it('names each marker after its profile or content for assistive tech', async () => {
    const post = makePoi({
      id: 'p1',
      lat: 47.1,
      lon: 19.1,
      kind: 'post',
      publicName: 'Alice',
      postContent: 'Free compost',
    })
    await mountMap({ items: [items[0], post] })
    await flushPromises()

    const labels = (L.marker as any).mock.results.map(({ value: m }: any) => {
      const onAdd = m.on.mock.calls.find(([event]: [string]) => event === 'add')[1]
      onAdd()
      return m.getElement().getAttribute('aria-label')
    })
    expect(labels).toEqual(['Alice', 'Free compost'])
  })

  it('renders markers for items without image property', async () => {
    const noImageItems = items.map(({ image, ...rest }) => rest)
    await mountMap({ items: noImageItems })
    await flushPromises()

    expect(L.marker).toHaveBeenCalledTimes(noImageItems.length)
  })

  it('uses raster tile layer from MAP_TILE_URL config', async () => {
    const tileUrl = 'https://tiles.example.com/{z}/{x}/{y}.png'
    ;(globalThis as any).__APP_CONFIG__ = { ...__APP_CONFIG__, MAP_TILE_URL: tileUrl }
    await mountMap()
    await flushPromises()

    expect(L.tileLayer).toHaveBeenCalledOnce()
    const [url] = (L.tileLayer as any).mock.calls[0]
    expect(url).toBe(tileUrl)
    ;(globalThis as any).__APP_CONFIG__ = { ...__APP_CONFIG__, MAP_TILE_URL: '' }
  })

  it('switches to MAP_TILE_URL_DARK tiles with the colour mode', async () => {
    const tileUrl = 'https://tiles.example.com/day/{z}/{x}/{y}.png'
    const darkTileUrl = 'https://tiles.example.com/night/{z}/{x}/{y}.png'
    ;(globalThis as any).__APP_CONFIG__ = {
      ...__APP_CONFIG__,
      MAP_TILE_URL: tileUrl,
      MAP_TILE_URL_DARK: darkTileUrl,
    }
    colorMode.value = 'dark'
    await mountMap()
    await flushPromises()

    expect((L.tileLayer as any).mock.calls[0][0]).toBe(darkTileUrl)
    const layer = (L.tileLayer as any).mock.results[0].value

    colorMode.value = 'light'
    await nextTick()

    expect(layer.setUrl).toHaveBeenLastCalledWith(tileUrl)
    ;(globalThis as any).__APP_CONFIG__ = {
      ...__APP_CONFIG__,
      MAP_TILE_URL: '',
      MAP_TILE_URL_DARK: '',
    }
  })

  it('substitutes the {lang} token with the current locale', async () => {
    ;(globalThis as any).__APP_CONFIG__ = {
      ...__APP_CONFIG__,
      MAP_TILE_URL: 'https://tiles.example.com/light-{lang}/{z}/{x}/{y}.png',
    }
    await mountMap()
    await flushPromises()

    expect((L.tileLayer as any).mock.calls[0][0]).toBe(
      'https://tiles.example.com/light-en/{z}/{x}/{y}.png'
    )
    ;(globalThis as any).__APP_CONFIG__ = { ...__APP_CONFIG__, MAP_TILE_URL: '' }
  })

  it('substitutes every {lang} token, not only the first', async () => {
    ;(globalThis as any).__APP_CONFIG__ = {
      ...__APP_CONFIG__,
      MAP_TILE_URL: 'https://tiles.example.com/{lang}/light-{lang}/{z}/{x}/{y}.png',
    }
    await mountMap()
    await flushPromises()

    expect((L.tileLayer as any).mock.calls[0][0]).toBe(
      'https://tiles.example.com/en/light-en/{z}/{x}/{y}.png'
    )
    ;(globalThis as any).__APP_CONFIG__ = { ...__APP_CONFIG__, MAP_TILE_URL: '' }
  })

  it('keeps MAP_TILE_URL in dark mode when no dark tiles are configured', async () => {
    const tileUrl = 'https://tiles.example.com/{z}/{x}/{y}.png'
    ;(globalThis as any).__APP_CONFIG__ = { ...__APP_CONFIG__, MAP_TILE_URL: tileUrl }
    colorMode.value = 'dark'
    await mountMap()
    await flushPromises()

    expect((L.tileLayer as any).mock.calls[0][0]).toBe(tileUrl)
    colorMode.value = 'light'
    ;(globalThis as any).__APP_CONFIG__ = { ...__APP_CONFIG__, MAP_TILE_URL: '' }
  })

  it('skips tile layer and logs error when MAP_TILE_URL is empty', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    await mountMap()
    await flushPromises()

    expect(L.tileLayer).not.toHaveBeenCalled()
    expect(errorSpy).toHaveBeenCalledWith(expect.stringContaining('MAP_TILE_URL'))
    errorSpy.mockRestore()
  })

  it('calls popup.update() on nextTick after popupopen to re-measure teleported content', async () => {
    await mountMap()
    await flushPromises()

    // Get the first created marker instance
    const markerInstance = (L.marker as any).mock.results[0].value
    const onCalls = markerInstance.on.mock.calls

    // Find the popupopen handler
    const popupopenCall = onCalls.find((c: any) => c[0] === 'popupopen')
    expect(popupopenCall).toBeDefined()
    const handler = popupopenCall[1]

    // Create a fake popup event with an update spy
    const popupUpdate = vi.fn()
    const fakeEvent = {
      popup: {
        getElement: () => {
          const el = document.createElement('div')
          const content = document.createElement('div')
          content.className = 'leaflet-popup-content'
          el.appendChild(content)
          return el
        },
        update: popupUpdate,
        isOpen: () => true,
      },
    }

    // Fire the async handler and wait for it + nextTick to complete
    await handler(fakeEvent)
    await flushPromises()
    await nextTick()

    expect(popupUpdate).toHaveBeenCalledOnce()
  })

  it(`uses ${POI_ICON_SIZE}×${POI_ICON_SIZE} iconSize for avatar icons`, async () => {
    await mountMap()
    await flushPromises()

    const calls = (L.marker as any).mock.calls
    const aliceIcon = calls[0][1].icon
    expect(aliceIcon.iconSize).toEqual([POI_ICON_SIZE, POI_ICON_SIZE])
    expect(aliceIcon.iconAnchor).toEqual([POI_ICON_SIZE / 2, POI_ICON_SIZE / 2])
  })

  it('registers moveend listener during map init', async () => {
    await mountMap()
    await flushPromises()

    const mapInstance = (L.map as any).mock.results[0].value
    const moveendCall = mapInstance.on.mock.calls.find((c: any) => c[0] === 'moveend')
    expect(moveendCall).toBeDefined()
  })

  it('puts the tools slot inside the map controls', () => {
    const wrapper = mount(OsmPoiMap as any, {
      props: { items: [], iconResolver: () => DummyIcon, initialCenter: [47.0, 19.0] },
      slots: { tools: '<button class="extra-tool" />' },
    })
    expect(wrapper.find('.map-controls .extra-tool').exists()).toBe(true)
  })

  it('initializes at the provided initialCenter and the default zoom', async () => {
    await mountMap({ initialCenter: [47.0, 19.0] as [number, number] })
    await flushPromises()

    const mapCall = (L.map as any).mock.calls[0][1]
    expect(mapCall.center).toEqual([47.0, 19.0])
    expect(mapCall.zoom).toBe(MAP_DEFAULT_ZOOM)
  })

  it('defers highlightedLocation when container has zero dimensions and replays on resize', async () => {
    const wrapper = await mountMap({ initialCenter: [47.0, 19.0] as [number, number] })
    await flushPromises()

    const mapInstance = (L.map as any).mock.results[0].value

    // Simulate zero-size container (KeepAlive deactivation)
    mapInstance.getSize.mockReturnValue({ x: 0, y: 0 })
    mapInstance.flyTo.mockClear()

    // Change highlightedLocation while hidden — flyTo should not fire
    await wrapper.setProps({ highlightedLocation: [50.0, 14.0] as [number, number] })
    await nextTick()
    expect(mapInstance.flyTo).not.toHaveBeenCalled()

    // Restore non-zero size and trigger the ResizeObserver callback
    mapInstance.getSize.mockReturnValue({ x: 1000, y: 800 })

    const roCallback = resizeObserverCallbacks[resizeObserverCallbacks.length - 1]!
    roCallback()

    // Deferred highlight is drained: flyTo to the search-focus zoom
    expect(mapInstance.flyTo).toHaveBeenCalledWith([50.0, 14.0], 10, { duration: 1 })
  })

  it('suppresses bounds:changed when container has zero dimensions', async () => {
    const wrapper = await mountMap()
    await flushPromises()

    const mapInstance = (L.map as any).mock.results[0].value
    const moveendHandler = mapInstance.on.mock.calls.find((c: any) => c[0] === 'moveend')[1]
    const emittedCount = () => wrapper.emitted('bounds:changed')?.length ?? 0
    const before = emittedCount()

    mapInstance.getSize.mockReturnValue({ x: 0, y: 0 })
    moveendHandler()
    expect(emittedCount()).toBe(before)

    mapInstance.getSize.mockReturnValue({ x: 1000, y: 800 })
    moveendHandler()
    expect(emittedCount()).toBe(before + 1)
  })

  it('reports every settled move at once, without waiting', async () => {
    const wrapper = await mountMap()
    await flushPromises()

    const mapInstance = (L.map as any).mock.results[0].value
    const moveendHandler = mapInstance.on.mock.calls.find((c: any) => c[0] === 'moveend')[1]
    const before = wrapper.emitted('bounds:changed')?.length ?? 0

    mapInstance.getBounds = vi.fn(() => ({
      getSouth: () => 45.0,
      getNorth: () => 48.0,
      getWest: () => 16.0,
      getEast: () => 23.0,
    }))
    moveendHandler()
    moveendHandler()

    const emitted = wrapper.emitted('bounds:changed')!
    expect(emitted).toHaveLength(before + 2)
    expect(emitted.at(-1)).toEqual([
      { bounds: { south: 45.0, north: 48.0, west: 16.0, east: 23.0 }, zoom: expect.any(Number) },
    ])
  })

  describe('marker emphasis and pulse', () => {
    const elementOf = (index: number) =>
      (L.marker as any).mock.results[index].value.getElement() as HTMLElement

    it('emphasises the marker for emphasizedPoi and moves the emphasis on change', async () => {
      const wrapper = await mountMap()
      await flushPromises()

      await wrapper.setProps({ emphasizedPoi: { id: '1', point: null } })
      expect(elementOf(0).classList.contains('poi-emphasized')).toBe(true)

      await wrapper.setProps({ emphasizedPoi: { id: '2', point: null } })
      expect(elementOf(0).classList.contains('poi-emphasized')).toBe(false)
      expect(elementOf(1).classList.contains('poi-emphasized')).toBe(true)

      await wrapper.setProps({ emphasizedPoi: null })
      expect(elementOf(1).classList.contains('poi-emphasized')).toBe(false)
    })

    it('ignores items with neither a marker nor a location', async () => {
      const wrapper = await mountMap()
      await flushPromises()

      await expect(
        wrapper.setProps({ emphasizedPoi: { id: 'missing', point: null } })
      ).resolves.not.toThrow()
    })

    describe('items inside a cluster', () => {
      const cluster: MapCluster = {
        type: 'cluster',
        id: 300,
        lat: 47.0,
        lon: 19.0,
        count: 3,
        expansionZoom: MAP_MAX_ZOOM,
      }
      // 10 px from the cluster at the mock's scale: within its reach.
      const member = { id: 'm1', point: { lat: 47.0, lon: 19.01 } }
      const clusterElement = () =>
        (L.marker as any).mock.results[0].value.getElement() as HTMLElement

      it('emphasises the cluster holding an item without its own marker', async () => {
        const wrapper = await mountMap({ items: [], clusters: [cluster] })
        await flushPromises()

        await wrapper.setProps({ emphasizedPoi: member })
        expect(clusterElement().classList.contains('poi-emphasized')).toBe(true)

        await wrapper.setProps({ emphasizedPoi: null })
        expect(clusterElement().classList.contains('poi-emphasized')).toBe(false)
      })

      it('leaves a cluster alone when the item lies outside its reach', async () => {
        const wrapper = await mountMap({ items: [], clusters: [cluster] })
        await flushPromises()

        await wrapper.setProps({ emphasizedPoi: { id: 'far', point: { lat: 47.0, lon: 19.5 } } })
        expect(clusterElement().classList.contains('poi-emphasized')).toBe(false)
      })

      it("pulses the cluster, then the item's own marker once it appears", async () => {
        const wrapper = await mountMap({ items: [], clusters: [cluster] })
        await flushPromises()

        await wrapper.setProps({ pulsePoi: { id: '1', point: { lat: 47.0, lon: 19.01 } } })
        expect(clusterElement().classList.contains('poi-pulse')).toBe(true)

        await wrapper.setProps({ clusters: [], items })
        await flushPromises()
        expect(clusterElement().classList.contains('poi-pulse')).toBe(false)
        expect(elementOf(1).classList.contains('poi-pulse')).toBe(true)
      })
    })

    it('pulses a marker for three seconds', async () => {
      const wrapper = await mountMap()
      await flushPromises()
      vi.useFakeTimers()

      await wrapper.setProps({ pulsePoi: { id: '1', point: null } })
      expect(elementOf(0).classList.contains('poi-pulse')).toBe(true)

      vi.advanceTimersByTime(3000)
      expect(elementOf(0).classList.contains('poi-pulse')).toBe(false)
      vi.useRealTimers()
    })

    it('pulses a marker that appears shortly after the request', async () => {
      const wrapper = await mountMap({ items: [] })
      await flushPromises()

      await wrapper.setProps({ pulsePoi: { id: '1', point: null } })
      await wrapper.setProps({ items })
      await flushPromises()

      expect(elementOf(0).classList.contains('poi-pulse')).toBe(true)
    })
  })

  describe('focusBounds', () => {
    const bounds = { south: 47.35, north: 47.61, west: 18.93, east: 19.33 }

    it('flies to fit the bounds', async () => {
      const wrapper = await mountMap()
      await flushPromises()
      const mapInstance = (L.map as any).mock.results[0].value

      await wrapper.setProps({ focusBounds: bounds })
      await flushPromises()

      expect(mapInstance.flyToBounds).toHaveBeenCalledWith(
        [
          [47.35, 18.93],
          [47.61, 19.33],
        ],
        { duration: 1 }
      )
    })

    it('defers while the container has no size and replays on resize', async () => {
      const wrapper = await mountMap()
      await flushPromises()
      const mapInstance = (L.map as any).mock.results[0].value
      mapInstance.getSize.mockReturnValue({ x: 0, y: 0 })

      await wrapper.setProps({ focusBounds: bounds })
      await nextTick()
      expect(mapInstance.flyToBounds).not.toHaveBeenCalled()

      mapInstance.getSize.mockReturnValue({ x: 1000, y: 800 })
      resizeObserverCallbacks[resizeObserverCallbacks.length - 1]!()

      // The map is only now showing: it jumps instead of flying.
      expect(mapInstance.flyToBounds).not.toHaveBeenCalled()
      expect(mapInstance.fitBounds).toHaveBeenCalledWith(
        [
          [47.35, 18.93],
          [47.61, 19.33],
        ],
        { animate: false }
      )
    })

    it('applies bounds given before the map is ready, before the first viewport report', async () => {
      const wrapper = await mountMap({ focusBounds: bounds })
      await flushPromises()
      const mapInstance = (L.map as any).mock.results[0].value

      expect(mapInstance.fitBounds).toHaveBeenCalledWith(
        [
          [47.35, 18.93],
          [47.61, 19.33],
        ],
        { animate: false }
      )
      expect(mapInstance.flyToBounds).not.toHaveBeenCalled()
      // The fit happens before the map's first bounds:changed report.
      const fitOrder = mapInstance.fitBounds.mock.invocationCallOrder[0]
      const firstReportOrder = mapInstance.getBounds.mock.invocationCallOrder[0]
      expect(fitOrder).toBeLessThan(firstReportOrder)
      expect(wrapper.emitted('bounds:changed')).toBeTruthy()
    })
  })

  describe('highlightedLocation', () => {
    it('flies to the point at the search-focus zoom', async () => {
      const wrapper = await mountMap()
      await flushPromises()

      const mapInstance = (L.map as any).mock.results[0].value
      mapInstance.flyTo.mockClear()

      await wrapper.setProps({ highlightedLocation: [47.5, 19.0] as [number, number] })
      await flushPromises()

      expect(mapInstance.flyTo).toHaveBeenCalledWith([47.5, 19.0], 10, { duration: 1 })
    })

    it('flies again on subsequent highlightedLocation change', async () => {
      const wrapper = await mountMap()
      await flushPromises()

      const mapInstance = (L.map as any).mock.results[0].value

      await wrapper.setProps({ highlightedLocation: [47.5, 19.0] as [number, number] })
      await flushPromises()
      mapInstance.flyTo.mockClear()

      await wrapper.setProps({ highlightedLocation: [48.0, 16.3] as [number, number] })
      await flushPromises()

      expect(mapInstance.flyTo).toHaveBeenCalledWith([48.0, 16.3], 10, { duration: 1 })
    })
  })

  describe('diff-based updateMarkers', () => {
    it('adds only new markers without clearing existing ones on items update', async () => {
      const wrapper = await mountMap({ items: [items[0]] })
      await flushPromises()

      const initialMarkerCount = (L.marker as any).mock.calls.length
      expect(initialMarkerCount).toBe(1)

      const pointLayerInstance = (L.layerGroup as any).mock.results[0].value

      // Update: add one more item
      await wrapper.setProps({ items: [items[0], items[1]] })
      await flushPromises()

      // Should have created only 1 additional marker (not cleared + rebuilt 2)
      expect((L.marker as any).mock.calls.length).toBe(initialMarkerCount + 1)
      // addLayer should have been called for the new marker
      expect(pointLayerInstance.addLayer).toHaveBeenCalled()

      // Trigger another update with same items — no new markers should be created
      const markerCountBefore = (L.marker as any).mock.calls.length
      await wrapper.setProps({ items: [items[0], items[1]] })
      await flushPromises()
      // Same array reference won't trigger the watcher, so force with a new array
      await wrapper.setProps({ items: [...[items[0], items[1]]] })
      await flushPromises()
      expect((L.marker as any).mock.calls.length).toBe(markerCountBefore)
    })

    it('removes stale markers when items are removed', async () => {
      const wrapper = await mountMap({ items: [items[0], items[1]] })
      await flushPromises()

      const pointLayerInstance = (L.layerGroup as any).mock.results[0].value

      // Remove the second item
      await wrapper.setProps({ items: [items[0]] })
      await flushPromises()

      expect(pointLayerInstance.removeLayer).toHaveBeenCalled()
    })

    it('re-renders a POI icon when its match highlight changes', async () => {
      // POI data is otherwise immutable per id, but the highlight follows
      // the viewer's dating prefs, so a refetch can flip it.
      const wrapper = await mountMap({ items: [{ ...items[0], highlighted: false }] })
      await flushPromises()
      const setIcon = (L.marker as any).mock.results[0].value.setIcon

      await wrapper.setProps({ items: [{ ...items[0], highlighted: true }] })
      await flushPromises()

      expect(setIcon).toHaveBeenCalledTimes(1)
      expect(setIcon.mock.calls[0][0].html).toContain('highlighted')
      expect((L.marker as any).mock.calls.length).toBe(1)
    })

    it('re-renders existing POI icons when the iconResolver changes', async () => {
      // The resolver can depend on viewer state (e.g. photo access), so a new
      // resolver must reach markers already on the map without recreating them.
      const wrapper = await mountMap({ items: [items[0], items[1]] })
      await flushPromises()
      // setIcon is one spy shared by every mock marker (see markerProto).
      const setIcon = (L.marker as any).mock.results[0].value.setIcon

      const HiddenIcon = () => '<div class="hidden-avatar"></div>'
      await wrapper.setProps({ iconResolver: () => HiddenIcon })
      await flushPromises()

      expect(setIcon).toHaveBeenCalledTimes(2)
      for (const [icon] of setIcon.mock.calls) expect(icon.html).toContain('hidden-avatar')
      expect((L.marker as any).mock.calls.length).toBe(2)
    })
  })

  describe('updateClusterMarkers', () => {
    const clusters: MapCluster[] = [
      { type: 'cluster', id: 100, lat: 47.5, lon: 19.0, count: 5, expansionZoom: 8 },
      { type: 'cluster', id: 200, lat: 48.0, lon: 16.0, count: 3, expansionZoom: 10 },
    ]

    it('creates cluster markers and removes stale ones on prop change', async () => {
      const wrapper = await mountMap({ items: [], clusters })
      await flushPromises()

      // 0 point markers + 2 cluster markers = 2 total L.marker calls
      expect((L.marker as any).mock.calls.length).toBe(2)

      // Remove one cluster
      await wrapper.setProps({ clusters: [clusters[0]] })
      await flushPromises()

      const clusterLayerInstance = (L.layerGroup as any).mock.results[1].value
      expect(clusterLayerInstance.removeLayer).toHaveBeenCalled()
    })

    it('does not update existing cluster markers when fields change between batches', async () => {
      // Per-session contract: cluster fields are immutable per id.
      // cluster_id is supercluster's per-index identifier and the index
      // is cached per (profile, tagIds) on the backend, so the same id
      // never legitimately appears with different fields. Filter changes
      // produce entirely different ids, not same id with new count.
      const wrapper = await mountMap({ items: [], clusters: [clusters[0]] })
      await flushPromises()

      const markerInstance = (L.marker as any).mock.results[0].value
      const markerCountBefore = (L.marker as any).mock.calls.length

      // Same id with different fields would have triggered shouldUpdate +
      // apply pre-fix. Now nothing happens: no new marker, no setLatLng,
      // no setIcon. The marker keeps its original construction-time state.
      const updated: MapCluster = {
        type: 'cluster',
        id: 100,
        lat: 49.0,
        lon: 20.0,
        count: 8,
        expansionZoom: 9,
      }
      await wrapper.setProps({ clusters: [updated] })
      await flushPromises()

      expect((L.marker as any).mock.calls.length).toBe(markerCountBefore)
      expect(markerInstance.setLatLng).not.toHaveBeenCalled()
      expect(markerInstance.setIcon).not.toHaveBeenCalled()
    })

    it('cluster click at max zoom centres on it and asks to open the grid', async () => {
      const maxZoomCluster: MapCluster = {
        type: 'cluster',
        id: 300,
        lat: 47.0,
        lon: 19.0,
        count: 2,
        expansionZoom: MAP_MAX_ZOOM,
      }
      const wrapper = await mountMap({ items: [], clusters: [maxZoomCluster] })
      await flushPromises()

      const mapInstance = (L.map as any).mock.results[0].value
      const clusterMarkerInstance = (L.marker as any).mock.results[0].value
      const clickHandler = clusterMarkerInstance.on.mock.calls.find(
        (c: any) => c[0] === 'click'
      )?.[1]
      expect(clickHandler).toBeDefined()

      clickHandler()

      expect(mapInstance.setView).toHaveBeenCalledWith([47.0, 19.0], MAP_MAX_ZOOM)
      expect(wrapper.emitted('cluster:max-zoom')).toHaveLength(1)
      expect(mapInstance.flyTo).not.toHaveBeenCalled()
    })

    it('cluster click below max zoom flies to expansion zoom', async () => {
      await mountMap({ items: [], clusters: [clusters[0]] })
      await flushPromises()

      const mapInstance = (L.map as any).mock.results[0].value
      const clusterMarkerInstance = (L.marker as any).mock.results[0].value
      const clickHandler = clusterMarkerInstance.on.mock.calls.find(
        (c: any) => c[0] === 'click'
      )?.[1]
      expect(clickHandler).toBeDefined()

      clickHandler()

      expect(mapInstance.flyTo).toHaveBeenCalledWith([47.5, 19.0], 8, { duration: 0.5 })
    })
  })

  describe('init guard and marker clicks', () => {
    it('calls L.map exactly once even after reactive prop updates', async () => {
      const wrapper = await mountMap()
      await flushPromises()

      const mapCallsBefore = (L.map as any).mock.calls.length

      // Additional prop updates should not re-init the map
      await wrapper.setProps({ highlightedLocation: [48.0, 20.0] as [number, number] })
      await flushPromises()
      await wrapper.setProps({ items: [items[0]] })
      await flushPromises()

      expect((L.map as any).mock.calls.length).toBe(mapCallsBefore)
    })

    it('emits item:select when a marker is clicked', async () => {
      const wrapper = await mountMap({ items: [items[0]] })
      await flushPromises()

      const markerInstance = (L.marker as any).mock.results[0].value
      const clickHandler = markerInstance.on.mock.calls.find((c: any) => c[0] === 'click')?.[1]
      clickHandler()

      expect(wrapper.emitted('item:select')).toEqual([[String(items[0]!.id)]])
    })
  })

  describe('popup data fetching', () => {
    it('calls fetchPopupData and updates popupItem with full data', async () => {
      const fetchPopupData = vi.fn().mockResolvedValue({ name: 'Alice Full' })
      await mountMap({ fetchPopupData })
      await flushPromises()

      const markerInstance = (L.marker as any).mock.results[0].value
      const popupopenCall = markerInstance.on.mock.calls.find((c: any) => c[0] === 'popupopen')
      const handler = popupopenCall[1]

      const popupUpdate = vi.fn()
      const fakeEvent = {
        popup: {
          getElement: () => {
            const el = document.createElement('div')
            const content = document.createElement('div')
            content.className = 'leaflet-popup-content'
            el.appendChild(content)
            return el
          },
          update: popupUpdate,
          isOpen: () => true,
        },
      }

      await handler(fakeEvent)
      await flushPromises()
      await nextTick()

      expect(fetchPopupData).toHaveBeenCalledWith('1', expect.any(AbortSignal))
      expect(popupUpdate).toHaveBeenCalled()
    })

    it('does not update popupItem when fetchPopupData rejects', async () => {
      const fetchPopupData = vi.fn().mockRejectedValue(new Error('network'))
      await mountMap({ fetchPopupData })
      await flushPromises()

      const markerInstance = (L.marker as any).mock.results[0].value
      const popupopenCall = markerInstance.on.mock.calls.find((c: any) => c[0] === 'popupopen')
      const handler = popupopenCall[1]

      const popupUpdate = vi.fn()
      const fakeEvent = {
        popup: {
          getElement: () => {
            const el = document.createElement('div')
            const content = document.createElement('div')
            content.className = 'leaflet-popup-content'
            el.appendChild(content)
            return el
          },
          update: popupUpdate,
          isOpen: () => true,
        },
      }

      // Should not throw
      await handler(fakeEvent)
      await flushPromises()
    })

    it('skips popup update when popup is closed before fetch resolves', async () => {
      let resolvePromise: (v: unknown) => void
      const fetchPopupData = vi.fn(
        () =>
          new Promise((resolve) => {
            resolvePromise = resolve
          })
      )
      await mountMap({ fetchPopupData })
      await flushPromises()

      const markerInstance = (L.marker as any).mock.results[0].value
      const popupopenCall = markerInstance.on.mock.calls.find((c: any) => c[0] === 'popupopen')
      const handler = popupopenCall[1]

      const popupUpdate = vi.fn()
      let isOpen = true
      const fakeEvent = {
        popup: {
          getElement: () => {
            const el = document.createElement('div')
            const content = document.createElement('div')
            content.className = 'leaflet-popup-content'
            el.appendChild(content)
            return el
          },
          update: popupUpdate,
          isOpen: () => isOpen,
        },
      }

      const handlerPromise = handler(fakeEvent)

      // Close the popup before the fetch resolves
      isOpen = false
      resolvePromise!({ name: 'Alice Full' })

      await handlerPromise
      await flushPromises()
      await nextTick()

      // popup.update should NOT have been called since popup closed
      expect(popupUpdate).not.toHaveBeenCalled()
    })
  })

  describe('map controls', () => {
    function mapInstance() {
      return (L.map as any).mock.results[0].value
    }

    it('zooms the map in and out', async () => {
      const wrapper = await mountMap()
      const controls = wrapper.findComponent({ name: 'MapControls' })
      controls.vm.$emit('zoom:in')
      controls.vm.$emit('zoom:out')
      expect(mapInstance().zoomIn).toHaveBeenCalledOnce()
      expect(mapInstance().zoomOut).toHaveBeenCalledOnce()
    })

    it('places the controls above the given bottom inset', async () => {
      const wrapper = await mountMap({ controlsBottomInset: 120 })
      const style = (wrapper.element as HTMLElement).style
      expect(style.getPropertyValue('--map-controls-bottom-inset')).toBe('120px')
    })
  })
})
