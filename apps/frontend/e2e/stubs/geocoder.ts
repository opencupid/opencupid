import type { Route } from '@playwright/test'

/** The places the Photon stub knows; extent is [west, north, east, south]. */
const PLACES = [
  { name: 'Berlin', lat: 52.52, lon: 13.405, extent: [13.088, 52.675, 13.761, 52.338] },
  { name: 'Potsdam', lat: 52.39, lon: 13.06, extent: [12.887, 52.514, 13.169, 52.342] },
  { name: 'Leipzig', lat: 51.34, lon: 12.37, extent: [12.237, 51.448, 12.542, 51.238] },
  { name: 'Hamburg', lat: 53.55, lon: 9.99, extent: [9.73, 53.74, 10.33, 53.39] },
]

const feature = (p: (typeof PLACES)[number]) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [p.lon, p.lat] },
  properties: { name: p.name, countrycode: 'DE', extent: p.extent },
})

/**
 * Answers Photon search (`/api/?q=`) by name prefix and reverse lookups
 * (`/reverse?lat=&lon=`) with the nearest place.
 */
export function fulfillPhoton(route: Route) {
  const url = new URL(route.request().url())
  let places = PLACES
  if (url.pathname.startsWith('/reverse')) {
    const lat = Number(url.searchParams.get('lat'))
    const lon = Number(url.searchParams.get('lon'))
    const dist = (p: (typeof PLACES)[number]) => (p.lat - lat) ** 2 + (p.lon - lon) ** 2
    places = [...PLACES].sort((a, b) => dist(a) - dist(b)).slice(0, 1)
  } else {
    const q = (url.searchParams.get('q') ?? '').toLowerCase()
    places = PLACES.filter((p) => p.name.toLowerCase().startsWith(q))
  }
  return route.fulfill({ json: { type: 'FeatureCollection', features: places.map(feature) } })
}
