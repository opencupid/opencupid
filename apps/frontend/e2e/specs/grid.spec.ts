import { test, expect, type Page } from '../fixtures'

/** Street level around the seeded neighbourhood (Berlin Mitte), as w,s,e,n. */
const MITTE_BBOX = '13.37,52.50,13.44,52.54'

const grid = (page: Page) => page.getByRole('region', { name: /& around$/ })
const card = (page: Page, name: string) => grid(page).getByRole('button', { name, exact: false })

async function openGrid(page: Page, query = `bbox=${MITTE_BBOX}`) {
  const list = page.waitForResponse((res) => res.url().includes('/api/find/list'))
  await page.goto(`/browse/grid?${query}`)
  await list
  // Cards render progressively after the list arrives.
  await expect(card(page, 'Neighbour 06')).toBeVisible({ timeout: 15_000 })
}

test('lists the people and content of the map area', { tag: '@smoke' }, async ({ page }) => {
  await openGrid(page)

  await expect(grid(page)).toHaveAccessibleName('Berlin & around')
  await expect(card(page, 'Neighbour 16')).toBeVisible()
  await expect(card(page, 'Offering free compost, pick it up any weekend.')).toBeVisible()
  await expect(card(page, 'Mitte Urban Gardeners')).toBeVisible()
  await expect(card(page, 'Leipzig Lou')).toBeHidden()
})

test('the tag filter narrows the results and clearing it restores them', async ({ page }) => {
  await openGrid(page)
  await expect(card(page, 'Neighbour 02')).toBeVisible()

  await grid(page).getByRole('button', { name: '+ tag' }).click()
  await grid(page).getByRole('listitem').getByText('Composting', { exact: true }).click()

  // Every third neighbour is tagged Composting (01, 04, 07, …), the rest Organic Gardening.
  await expect(page).toHaveURL(/[?&]tags=/)
  await expect(card(page, 'Neighbour 01')).toBeVisible()
  await expect(card(page, 'Neighbour 04')).toBeVisible()
  await expect(card(page, 'Neighbour 02')).toBeHidden()

  await grid(page).getByRole('button', { name: 'Remove Composting' }).click()
  await expect(page).not.toHaveURL(/[?&]tags=/)
  await expect(card(page, 'Neighbour 02')).toBeVisible()
})

test('content type toggles show and hide each kind', async ({ page }) => {
  await openGrid(page)
  const kinds = {
    People: card(page, 'Neighbour 06'),
    Posts: card(page, 'Offering free compost, pick it up any weekend.'),
    Events: card(page, 'Seed swap in the community garden.'),
    Communities: card(page, 'Mitte Urban Gardeners'),
  }
  const types = grid(page).getByRole('group', { name: 'Content types' })
  for (const [kind, item] of Object.entries(kinds)) {
    const toggle = types.getByRole('button', { name: kind })
    await toggle.click()
    await expect(toggle).toHaveAttribute('aria-pressed', 'false')
    await expect(item).toBeHidden()
    await toggle.click()
    await expect(item).toBeVisible()
  }
})

test('the location field moves the search area', async ({ page }) => {
  await openGrid(page)

  const location = grid(page).getByRole('combobox', { name: 'Map area location' })
  await location.click()
  await page.keyboard.type('Leip')
  await page.getByRole('option', { name: /Leipzig/ }).click()

  await expect(grid(page)).toHaveAccessibleName('Leipzig & around')
  await expect(card(page, 'Leipzig Lou')).toBeVisible()
  await expect(card(page, 'Neighbour 06')).toBeHidden()
})

test(
  'a card opens its detail; going back keeps the filters and the scroll position',
  {
    tag: '@mobile',
  },
  async ({ page }) => {
    await openGrid(page)
    await grid(page).getByRole('button', { name: '+ tag' }).click()
    await grid(page).getByRole('listitem').getByText('Organic Gardening', { exact: true }).click()
    await expect(page).toHaveURL(/[?&]tags=/)
    const filteredUrl = page.url()

    const target = card(page, 'Neighbour 15')
    await target.scrollIntoViewIfNeeded()
    const before = await target.boundingBox()
    await target.click()
    await expect(page).toHaveURL(/\/browse\/grid\/profile\/\w+/)

    await page.goBack()
    await expect(page).toHaveURL(filteredUrl)
    await expect(card(page, 'Neighbour 01')).toBeHidden()
    await expect(target).toBeInViewport()
    // Restored to within a few pixels (the filter bar may settle slightly differently).
    const after = (await target.boundingBox())!
    expect(Math.abs(after.y - before!.y)).toBeLessThan(20)
  }
)
