import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { enableAutoUnmount, mount } from '@vue/test-utils'
import { ref } from 'vue'
import L from 'leaflet'

vi.mock('@/lib/i18n', () => ({
  useI18n: () => ({ t: (k: string) => k, locale: ref('en') }),
}))
vi.mock('@/features/app/composables/useAppColorMode', () => ({
  useAppColorMode: () => ref('light'),
}))

import OsmPoiMap from '../../components/OsmPoiMap.vue'

// Real Leaflet: what matters here is which events it fires, and what it
// reports while a flight is running.
enableAutoUnmount(afterEach)

const START: [number, number] = [47.5, 19]
const ITEM: [number, number] = [48.2, 16.4]
const OTHER: [number, number] = [46.2, 20.1]

let map: L.Map
let onResize: () => void
let wrapper: ReturnType<typeof mountMap>

function mountMap() {
  return mount(OsmPoiMap, {
    attachTo: document.body,
    props: { items: [], iconResolver: () => () => '', initialCenter: START },
  })
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const arrival = () => new Promise((resolve) => map.once('zoomend', resolve))

/** A real drag, in steps like a mouse makes them. */
async function drag(dx: number) {
  const at = (type: string, x: number) =>
    map.getContainer().dispatchEvent(
      new MouseEvent(type, {
        bubbles: true,
        clientX: x,
        clientY: 300,
        button: 0,
        which: 1,
      } as MouseEventInit)
    )
  at('mousedown', 300)
  for (let i = 1; i <= 5; i++) {
    at('mousemove', 300 + (dx * i) / 5)
    await sleep(16)
  }
  at('mouseup', 300 + dx)
}

function expectView([lat, lng]: [number, number], zoom: number) {
  expect(map.getZoom()).toBe(zoom)
  expect(map.getCenter().lat).toBeCloseTo(lat, 1)
  expect(map.getCenter().lng).toBeCloseTo(lng, 1)
}

beforeEach(() => {
  // jsdom has no layout and no 3D transforms; without them Leaflet jumps.
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(1000)
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(800)
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        onResize = callback
      }
      observe() {}
      disconnect() {}
    }
  )
  vi.spyOn(console, 'error').mockImplementation(() => {}) // no tile URL
  ;(L.Browser as { any3d: boolean }).any3d = true
  wrapper = mountMap()
  map = wrapper.emitted<[L.Map]>('map:ready')![0]![0]
  map.setView(START, 7, { animate: false })
})

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('focusItem and restoreZoom', () => {
  it('goes back to the earlier zoom around the item, once', async () => {
    wrapper.vm.focusItem(ITEM)
    await arrival()
    expectView(ITEM, 10)

    wrapper.vm.restoreZoom()
    await arrival()
    expectView(ITEM, 7)

    const flyTo = vi.spyOn(map, 'flyTo')
    wrapper.vm.restoreZoom()
    expect(flyTo).not.toHaveBeenCalled()
  })

  it('still ends at the item when restored in mid-flight', async () => {
    wrapper.vm.focusItem(ITEM)
    await sleep(200)
    wrapper.vm.restoreZoom()
    await arrival()
    expectView(ITEM, 7)
  })

  it('keeps the original zoom when another item is picked during the restore', async () => {
    wrapper.vm.focusItem(ITEM)
    await arrival()
    wrapper.vm.restoreZoom()
    await sleep(100)
    wrapper.vm.focusItem(OTHER)
    await arrival()
    expectView(OTHER, 10)

    wrapper.vm.restoreZoom()
    await arrival()
    expectView(OTHER, 7)
  })

  it('keeps the original zoom when moving on to another item', async () => {
    wrapper.vm.focusItem(ITEM)
    await arrival()
    wrapper.vm.focusItem(OTHER)
    await arrival()
    wrapper.vm.restoreZoom()
    await arrival()
    expectView(OTHER, 7)
  })

  it('keeps the zoom of a place picked after the item', async () => {
    wrapper.vm.focusItem(ITEM)
    await sleep(100)
    await wrapper.setProps({ highlightedLocation: OTHER })
    await arrival()
    wrapper.vm.restoreZoom()
    await sleep(100)
    expectView(OTHER, 10)
  })

  it('keeps a zoom the user chose', async () => {
    wrapper.vm.focusItem(ITEM)
    await arrival()
    map.setZoom(11, { animate: false })
    wrapper.vm.restoreZoom()
    await sleep(100)
    expectView(ITEM, 11)
  })

  it('restores around where the user dragged the map', async () => {
    wrapper.vm.focusItem(ITEM)
    await sleep(100)
    await drag(300)
    const { lat, lng } = map.getCenter()
    wrapper.vm.restoreZoom()
    await arrival()
    expectView([lat, lng], 7)
  })

  it('goes back to the zoom of an area the map was still flying to', async () => {
    const focusBounds = { south: 46, north: 47, west: 18, east: 20 }
    await wrapper.setProps({ focusBounds })
    const areaZoom = map.getBoundsZoom([
      [46, 18],
      [47, 20],
    ])
    await sleep(100)
    wrapper.vm.focusItem(ITEM)
    await arrival()
    wrapper.vm.restoreZoom()
    await arrival()
    expectView(ITEM, areaZoom)
  })

  it('does not zoom out to an item, nor back afterwards', async () => {
    map.setView(START, 12, { animate: false })
    wrapper.vm.focusItem(ITEM)
    await arrival()
    expectView(ITEM, 12)

    const flyTo = vi.spyOn(map, 'flyTo')
    wrapper.vm.restoreZoom()
    expect(flyTo).not.toHaveBeenCalled()
  })

  it('still ends at the item when an earlier zoom animation ends during the flight', async () => {
    wrapper.vm.focusItem(ITEM)
    await sleep(100)
    // What Leaflet's zoom animation does when it finishes: flyTo() leaves it running.
    map.fire('zoomend').fire('moveend')
    await sleep(100)
    wrapper.vm.restoreZoom()
    await arrival()
    expectView(ITEM, 7)
  })

  it('does not restore after a click on a cluster that does not split', async () => {
    await wrapper.setProps({
      clusters: [{ type: 'cluster', id: 1, lat: 48.2, lon: 16.4, count: 9, expansionZoom: 12 }],
    } as never)
    wrapper.vm.focusItem(ITEM)
    await arrival()
    const flyTo = vi.spyOn(map, 'flyTo')
    // The host closes the detail while handling the click, before the map
    // has started to zoom.
    map.getContainer().querySelector<HTMLElement>('.leaflet-marker-icon')!.click()
    expect(wrapper.emitted('cluster:max-zoom')).toHaveLength(1)
    wrapper.vm.restoreZoom()
    expect(flyTo).not.toHaveBeenCalled()
  })
})

describe('dragging the map during a flight', () => {
  it('finishes the restore around where the map was dragged', async () => {
    wrapper.vm.focusItem(ITEM)
    await arrival()
    wrapper.vm.restoreZoom()
    await sleep(100)
    await drag(300)
    const { lat, lng } = map.getCenter()
    await arrival()
    expectView([lat, lng], 7)
    expect(Math.abs(lng - ITEM[1])).toBeGreaterThan(0.1)
  })

  it('finishes the zoom to an item, which can still be restored', async () => {
    wrapper.vm.focusItem(ITEM)
    await sleep(100)
    await drag(300)
    await arrival()
    expect(map.getZoom()).toBe(10)
    wrapper.vm.restoreZoom()
    await arrival()
    expect(map.getZoom()).toBe(7)
  })

  it('leaves an ordinary drag alone', async () => {
    wrapper.vm.focusItem(ITEM)
    await arrival()
    const flyTo = vi.spyOn(map, 'flyTo')
    const settled = new Promise((resolve) => map.once('moveend', resolve))
    await drag(300)
    await settled
    expect(flyTo).not.toHaveBeenCalled()
    expect(map.options.inertia).toBe(true)
  })
})

describe('an item picked before the map is ready', () => {
  let becomeReady: () => void

  beforeEach(() => {
    // Not ready while it has no size, like in a hidden container.
    const size = vi.spyOn(map, 'getSize').mockReturnValue(L.point(0, 0))
    becomeReady = () => {
      size.mockRestore()
      onResize()
    }
  })

  it('is flown to once the map is ready, and restored', async () => {
    wrapper.vm.focusItem(ITEM)
    becomeReady()
    await arrival()
    expectView(ITEM, 10)
    wrapper.vm.restoreZoom()
    await arrival()
    expectView(ITEM, 7)
  })

  it('is dropped when its detail closes first', () => {
    const flyTo = vi.spyOn(map, 'flyTo')
    wrapper.vm.focusItem(ITEM)
    wrapper.vm.restoreZoom()
    becomeReady()
    expect(flyTo).not.toHaveBeenCalled()
  })

  it('gives way to a place picked after it, which closing the detail keeps', async () => {
    wrapper.vm.focusItem(ITEM)
    await wrapper.setProps({ highlightedLocation: OTHER })
    wrapper.vm.restoreZoom()
    becomeReady()
    await arrival()
    expectView(OTHER, 10)
  })
})
