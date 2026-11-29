import { test, expect, type Page } from '../fixtures'
import { latestLoginToken, loginViaApi } from '../auth'
import { personas } from '../personas'

/** Once the proof of work is solved, the Altcha checkbox is ticked and relabelled. */
async function solveCaptchaWidget(page: Page) {
  await page.getByRole('checkbox', { name: 'I am a human being' }).click()
  await expect(page.getByRole('checkbox', { name: 'Of course! Sorry for asking.' })).toBeChecked()
}

test.describe('logged out', () => {
  test.use({ persona: null })

  test(
    'logs in through the login form and the emailed link',
    { tag: '@smoke' },
    async ({ page }) => {
      const { email } = personas.loginForm
      await page.goto('/auth')
      await page.getByLabel('Email').fill(email)
      await solveCaptchaWidget(page)
      await page.getByRole('button', { name: 'Continue' }).click()
      await expect(page).toHaveURL(/\/magic-link/)

      // The link from the email, opened in the browser that requested it.
      const token = await latestLoginToken(page.request, email)
      await page.goto(`/magic-link?token=${token}`)

      await expect(page).toHaveURL(/\/browse/)
    }
  )

  test('returns to the deep link after logging in', async ({ page }) => {
    const { email } = personas.loginDeepLink
    await page.goto('/me/settings')
    await expect(page).toHaveURL(/\/auth\?redirect=/)

    await page.getByLabel('Email').fill(email)
    await solveCaptchaWidget(page)
    await page.getByRole('button', { name: 'Continue' }).click()
    await expect(page).toHaveURL(/\/magic-link/)

    const token = await latestLoginToken(page.request, email)
    const redirect = new URL(page.url()).searchParams.get('redirect')
    await page.goto(`/magic-link?${new URLSearchParams({ token, redirect: redirect! })}`)

    await expect(page).toHaveURL(/\/me\/settings$/)
  })

  test('a used link asks for a new one', async ({ page, request, expectApiError }) => {
    const { email } = personas.loginUsedLink
    // Spent elsewhere (a separate cookie jar), then opened here.
    const spentToken = await loginViaApi(request, email)
    expectApiError(422, '/auth/verify-token')
    await page.goto(`/magic-link?token=${spentToken}`)
    // Not the browser that asked for the link, so the link is captcha-gated.
    await page.getByRole('checkbox', { name: 'I am a human being' }).click()

    await expect(page.getByText("You've already used this link. Request a new one.")).toBeVisible()
    await page.getByTestId('request-new-link').click()
    await expect(page).toHaveURL(/\/auth/)
  })
})

test.describe('logged in', () => {
  // Logging out ends the session, so this test owns a fresh one instead of
  // the shared persona session.
  test.use({ persona: null })

  test('logging out revokes the session', async ({ page, request, allowApiError }) => {
    // Known bug #1785: the kept-alive map keeps fetching after logout (racy,
    // so tolerated rather than expected; the refresh is its knock-on).
    // #1787 unmounts the shell on auth:logout, but a gap remains: logout()
    // awaits POST /auth/logout before emitting auth:logout, and the response
    // clears the session cookie on arrival. A debounced viewport fetch that
    // fires in between goes out without a session (seen 2/10 under parallel
    // load). Follow-up fix: unmount the shell, or cancel the map's pending
    // fetches, before sending the logout request; then drop these lines.
    allowApiError(401, '/api/find/clusters')
    allowApiError(401, '/api/content/bounds')
    allowApiError(401, '/api/auth/refresh')
    const { email } = personas.logout
    await loginViaApi(page.request, email)
    const session = (await page.context().cookies()).find((c) => c.name === '__session')!

    await page.goto('/me/settings')
    await page.getByRole('button', { name: 'Logout' }).click()
    await expect(page).toHaveURL(/\/auth/)

    await page.goto('/me')
    await expect(page).toHaveURL(/\/auth\?redirect=/)
    // The session itself is dead, not just forgotten by this browser.
    const res = await request.get('/api/users/me', {
      headers: { cookie: `__session=${session.value}` },
    })
    expect(res.status()).toBe(401)
  })
})
