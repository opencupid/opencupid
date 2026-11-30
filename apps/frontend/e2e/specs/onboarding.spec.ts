import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { test, expect, type Page } from '../fixtures'
import { loginViaApi } from '../auth'

/** A photo with a face, shared with the backend's image tests. */
const FACE_PHOTO = path.join(
  import.meta.dirname,
  '../../../backend/src/__tests__/services/fixtures/face.jpg'
)

// Every test registers a brand-new user, who lands in onboarding. They live in
// Hamburg, away from the neighbourhood the map and grid specs count.
test.use({ persona: null })

test.beforeEach(async ({ page }) => {
  await loginViaApi(page.request, `onboarding-${randomUUID()}@e2e.test`)
  await page.goto('/onboarding')
})

const next = (page: Page) => page.getByRole('button', { name: 'Next' })

async function enterName(page: Page, name: string) {
  await page.getByLabel('My first name is...').fill(name)
  await next(page).click()
}

async function chooseFrom(page: Page, group: string, typed: string, option: RegExp | string) {
  await page.getByRole('group', { name: group }).getByRole('combobox').click()
  if (typed) await page.keyboard.type(typed)
  await page.getByRole('option', { name: option }).click()
  await page.keyboard.press('Escape')
}

/** Name, location, interests, languages and intro: the steps before the photo. */
async function completeSocialBasics(page: Page, name: string) {
  await enterName(page, name)
  await chooseFrom(page, "I'm from...", 'Hamb', /Hamburg/)
  await next(page).click()
  await chooseFrom(page, "I'm into...", '', 'Composting')
  await next(page).click()
  await expect(page.getByRole('group', { name: 'I speak...' })).toContainText('English')
  await next(page).click()
  await page.getByRole('main').getByRole('textbox').fill(`Hi, I am ${name}.`)
  await next(page).click()
  await expect(page.getByRole('group', { name: 'I look like...' })).toBeVisible()
}

async function finish(page: Page) {
  await expect(page.getByRole('heading', { name: 'All set!' })).toBeVisible()
  await page.getByRole('button', { name: 'Meet people' }).click()
  await expect(page).toHaveURL(/\/browse/)
}

async function ownProfile(page: Page) {
  const res = await page.request.get('/api/profiles/me')
  expect(res.ok()).toBe(true)
  return (await res.json()).profile
}

test(
  'a new user completes the social wizard with a photo',
  {
    tag: ['@smoke', '@mobile'],
  },
  async ({ page }) => {
    await completeSocialBasics(page, 'Olga')

    await page.getByRole('button', { name: 'Choose File' }).setInputFiles(FACE_PHOTO)
    await page
      .getByRole('dialog', { name: 'Add a photo' })
      .getByRole('button', { name: 'Looks good!' })
      .click()
    // The backend resizes the 2 MB photo and detects the face before it shows.
    await expect(page.getByRole('button', { name: 'Remove photo' })).toBeVisible({
      timeout: 20_000,
    })
    await next(page).click()

    // Social only: leave dating mode off.
    await expect(page.getByRole('checkbox', { name: 'Dating mode ON?' })).not.toBeChecked()
    await next(page).click()
    await finish(page)

    const profile = await ownProfile(page)
    expect(profile).toMatchObject({
      publicName: 'Olga',
      location: expect.objectContaining({ cityName: 'Hamburg' }),
      isOnboarded: true,
      isDatingActive: false,
    })
    expect(profile.profileImages).toHaveLength(1)

    // Finishing onboarding sends the welcome from the system profile.
    await page.goto('/inbox')
    await expect(page.getByText('I am Mookie, your host.')).toBeVisible()
  }
)

test('skipping the photo asks for confirmation first', async ({ page }) => {
  await completeSocialBasics(page, 'Petra')

  await next(page).click()
  const warning = page.getByRole('alert')
  await expect(warning).toContainText("Without a photo you will not be able to see others' photos.")
  await page.getByRole('button', { name: 'Continue without a photo' }).click()

  await expect(page.getByRole('checkbox', { name: 'Dating mode ON?' })).toBeVisible()
})

test('turning dating mode on walks through the dating steps', async ({ page }) => {
  await completeSocialBasics(page, 'Dora')
  await next(page).click()
  await page.getByRole('button', { name: 'Continue without a photo' }).click()
  await page.getByRole('checkbox', { name: 'Dating mode ON?' }).check()
  await next(page).click()

  await expect(page.getByRole('group', { name: 'I was born...' }).getByRole('slider')).toBeVisible()
  await next(page).click()
  // Button-style radios: the input is visually hidden, its label is the button.
  await page
    .getByRole('group', { name: 'I identify as...' })
    .getByText('Female', { exact: true })
    .click()
  await next(page).click()
  const situation = page.getByRole('group', { name: 'I am...' })
  await situation.getByText('Single', { exact: true }).click()
  await situation.getByText('No', { exact: true }).click()
  await next(page).click()
  await expect(page.getByRole('group', { name: 'I would like to find:' })).toBeVisible()
  await next(page).click()
  await expect(page.getByRole('group', { name: 'Who am I looking for?' })).toBeVisible()
  await next(page).click()
  await finish(page)

  expect(await ownProfile(page)).toMatchObject({
    publicName: 'Dora',
    isOnboarded: true,
    isDatingActive: true,
    gender: 'female',
    relationship: 'single',
    hasKids: 'no',
  })
})

test('going back keeps what was entered', async ({ page }) => {
  await enterName(page, 'Berta')
  await chooseFrom(page, "I'm from...", 'Hamb', /Hamburg/)
  await next(page).click()
  await expect(page.getByRole('group', { name: "I'm into..." })).toBeVisible()

  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByRole('group', { name: "I'm from..." })).toContainText('Hamburg')
  await page.getByRole('button', { name: 'Back' }).click()
  await expect(page.getByLabel('My first name is...')).toHaveValue('Berta')
  await expect(next(page)).toBeEnabled()
})
