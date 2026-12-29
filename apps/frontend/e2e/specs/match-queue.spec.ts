import { test, expect, type Page } from '../fixtures'

test.use({ persona: 'queue' })

const queue = (page: Page) => page.getByRole('region', { name: 'Your matches' })
const card = (page: Page, name: string) => queue(page).getByRole('article', { name, exact: true })

/** Does `action` and waits until the server knows the card it brings up was shown. */
async function untilNextIsShown(page: Page, action: () => Promise<void>) {
  const shown = page.waitForResponse((res) => /\/api\/match-queue\/\w+\/shown$/.test(res.url()))
  await action()
  await shown
}

/** The name on the only card; while one leaves there are two. */
async function personInFront(page: Page) {
  const front = queue(page).getByRole('article')
  await expect(front).toHaveCount(1)
  return (await front.getAttribute('aria-label'))!
}

/** Answers `name`'s card, which ignores clicks for a moment after it appears. */
async function answer(page: Page, name: string, button: 'Smile at them' | 'Pass') {
  await expect(async () => {
    const target = card(page, name)
    if (await target.isVisible()) {
      await target.getByRole('button', { name: button }).click({ timeout: 1_000 })
    }
    await expect(target).toBeHidden({ timeout: 1_000 })
  }).toPass({ timeout: 10_000 })
}

test('people smiled at or passed on do not come back', async ({ page }) => {
  await page.goto('/browse')
  await page.getByRole('button', { name: 'Your matches' }).click()
  await expect(page).toHaveURL(/\/matches$/)

  await expect(queue(page).getByText('Smiles you send here are anonymous')).toBeVisible()
  await untilNextIsShown(page, () => queue(page).getByRole('button', { name: 'Got it' }).click())

  const smiledAt = await personInFront(page)
  await untilNextIsShown(page, () => answer(page, smiledAt, 'Smile at them'))
  await expect(page.getByText(`You smiled at ${smiledAt}`)).toBeVisible()

  const passedOn = await personInFront(page)
  // The reload cancels open requests, so the pass has to be saved first.
  const passSaved = page.waitForResponse((res) => res.url().includes('/api/interactions/pass/'))
  await untilNextIsShown(page, () => answer(page, passedOn, 'Pass'))
  await passSaved

  // The order is fixed: anyone who came back would be in front again.
  await page.reload()
  const next = await personInFront(page)
  expect([smiledAt, passedOn]).not.toContain(next)

  await queue(page).getByRole('button', { name: 'Go back' }).click()
  await expect(page).toHaveURL(/\/browse$/)
})
