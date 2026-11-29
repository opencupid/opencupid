import { test, expect, type Page } from '../fixtures'
import { TILE_HOST } from '../env'

/** Street level around the seeded neighbourhood (Berlin Mitte), as w,s,e,n. */
const MITTE_BBOX = '13.37,52.50,13.44,52.54'
/** Street level around Potsdam, ~25 km south-west of the neighbourhood. */
const POTSDAM_BBOX = '13.025,52.37,13.095,52.41'

/** Opens the map fitted to `bbox`: the grid link fits the map, then the grid closes. */
async function openMapAt(page: Page, bbox: string) {
  await page.goto(`/browse/grid?bbox=${bbox}`)
  await page.getByRole('button', { name: 'Close grid' }).click()
  await expect(page).toHaveURL(/\/browse$/)
  await mapSettled(page)
}
const openMapAtMitte = (page: Page) => openMapAt(page, MITTE_BBOX)

const map = (page: Page) => page.getByRole('main')
const marker = (page: Page, name: string | RegExp) => map(page).getByRole('button', { name })
const cluster = (page: Page) => map(page).getByRole('button', { name: /^\d+$/ })
/** At low zoom the whole seeded neighbourhood (see the seed) is one cluster. */
const neighbourhood = (page: Page) => map(page).getByRole('button', { name: '22', exact: true })
/** The detail panel (the nearby-features sheet is a dialog too, without Back). */
const detailPanel = (page: Page) =>
  page.getByRole('dialog').filter({ has: page.getByRole('button', { name: 'Back' }) })

test(
  'renders tiles, far-away markers and a cluster of the neighbourhood',
  {
    tag: ['@smoke', '@mobile'],
  },
  async ({ page }) => {
    const tile = page.waitForRequest((req) => req.url().startsWith(TILE_HOST))
    await page.goto('/browse')

    await tile
    await expect(marker(page, 'Potsdam Pat')).toBeInViewport()
    await expect(marker(page, 'Leipzig Lou')).toBeInViewport()
    // 16 neighbours, the social and dating personas and 4 content items.
    await expect(neighbourhood(page)).toBeInViewport()
  }
)

test('zooming in splits the cluster into markers, zooming out joins them', async ({ page }) => {
  await page.goto('/browse')
  await expect(neighbourhood(page)).toBeVisible()
  await expect(marker(page, 'Neighbour 06')).toBeHidden()

  // The map stops at street level (MAP_MAX_ZOOM 12), where every neighbour has a marker.
  await zoom(page, '+', 5)
  await expect(marker(page, 'Neighbour 06')).toBeInViewport()
  await expect(marker(page, 'Neighbour 16')).toBeInViewport()

  await zoom(page, '−', 6)
  await expect(marker(page, 'Neighbour 06')).toBeHidden()
  await expect(cluster(page).first()).toBeVisible()
})

test.describe('layers', () => {
  test('each layer toggles its own markers', async ({ page }) => {
    await openMapAtMitte(page)
    const markers = {
      People: marker(page, 'Neighbour 06'),
      Posts: marker(page, 'Offering free compost, pick it up any weekend.'),
      Events: marker(page, 'Seed swap in the community garden.'),
      Communities: marker(page, 'Mitte Urban Gardeners'),
    }
    for (const m of Object.values(markers)) await expect(m).toBeInViewport()

    await page.getByRole('button', { name: 'Map layers' }).click()
    const layers = page.getByRole('tooltip', { name: /Map layers/ })
    for (const [layer, m] of Object.entries(markers)) {
      // Button-style checkboxes: the input is visually hidden, its label is the button.
      const toggle = layers.getByText(layer, { exact: true })
      await toggle.click()
      await expect(layers.getByRole('checkbox', { name: layer })).not.toBeChecked()
      await expect(m).toBeHidden()
      await toggle.click()
      await expect(m).toBeInViewport()
    }
  })
})

test(
  'a marker opens its detail panel; closing it keeps the map where it was',
  {
    tag: '@mobile',
  },
  async ({ page }) => {
    await openMapAtMitte(page)
    const neighbour = marker(page, 'Neighbour 06')
    const before = await neighbour.boundingBox()

    await neighbour.click()
    await expect(page).toHaveURL(/\/profile\/\w+/)
    await expect(detailPanel(page).getByText('Neighbour 06').first()).toBeVisible()

    await page.goBack()
    await expect(page).toHaveURL(/\/browse$/)
    // Same marker at the same spot on screen: the map kept its centre and zoom.
    await expect(neighbour).toBeInViewport()
    expect(await neighbour.boundingBox()).toEqual(before)
  }
)

test('every content marker opens its own detail panel', async ({ page }) => {
  await openMapAtMitte(page)
  const kinds = [
    { name: 'Offering free compost, pick it up any weekend.', url: /\/posts\/ce2epost/ },
    { name: 'Seed swap in the community garden.', url: /\/events\/ce2eevent/ },
    { name: 'Mitte Urban Gardeners', url: /\/communities\/ce2ecomm/ },
  ]
  for (const { name, url } of kinds) {
    await marker(page, name).click()
    await expect(page).toHaveURL(url)
    await expect(detailPanel(page).getByText(name).first()).toBeVisible()
    await page.goBack()
    await expect(page).toHaveURL(/\/browse$/)
    // The pointer is still on the marker, and its hover popup would cover the next one.
    await page.mouse.move(10, 400)
  }
})

test('panning fetches the markers of the new area', async ({ page }) => {
  await openMapAt(page, POTSDAM_BBOX)
  await zoom(page, '+', 1)
  await expect(marker(page, 'Potsdam Pat')).toBeInViewport()
  await expect(cluster(page).first()).not.toBeInViewport()

  // Drag the map towards Berlin, ~23 km east and ~15 km north.
  const refetch = page.waitForRequest((req) => req.url().includes('/api/find/clusters'))
  const box = (await map(page).boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 700, y + 450, { steps: 15 })
  await page.mouse.up()

  await refetch
  await expect(marker(page, 'Neighbour 06')).toBeInViewport()
})

/** Clicks the map's zoom button `times` times, letting each zoom finish. */
async function zoom(page: Page, button: '+' | '−', times: number) {
  for (let i = 0; i < times; i++) {
    await map(page).getByRole('button', { name: button, exact: true }).click()
    await mapSettled(page)
  }
}

/** Waits out Leaflet's zoom/pan animation (it ignores zoom clicks meanwhile). */
async function mapSettled(page: Page) {
  await page.waitForFunction(() => !document.querySelector('.leaflet-zoom-anim, .leaflet-pan-anim'))
}
