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
let wrapper: ReturnType<typeof mountMap>

function mountMap() {
  return mount(OsmPoiMap, {
    attachTo: document.body,
    props: { items: [], iconResolver: () => () => '', initialCenter: START },
  })
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const arrival = () => new Promise((resolve) => map.once('zoomend', resolve))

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
    // What Leaflet's drag handler does: stop the flight, then move the map.
    ;(map as unknown as { _stop: () => void })._stop()
    map.fire('dragstart')
    map.panBy([300, 0], { animate: false })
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
})
