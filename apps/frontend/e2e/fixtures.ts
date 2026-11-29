import { test as base, expect, type Page } from '@playwright/test'
import { BASE_URL, PHOTON_HOST, TILE_HOST } from './env'
import { fulfillPhoton } from './stubs/geocoder'
import { storageStatePath, type SessionPersona } from './personas'
import { allowedConsoleErrors } from './allowed-console'
import { nextClientIp } from './auth'

// 1×1 transparent PNG: every map tile.
const TILE_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
)

/** `required` errors must happen; the others are only tolerated. */
type ExpectedApiError = { status: number; path: string; required: boolean }

type Fixtures = {
  /** Who the test is logged in as; `null` runs logged out. */
  persona: SessionPersona | null
  expectedApiErrors: ExpectedApiError[]
  /** Declare an error response the test provokes (or a known bug causes); it must happen. */
  expectApiError: (status: number, path: string) => void
  /**
   * Tolerate an error response a known bug causes only some of the time (a
   * race). Cite the issue: nothing flags this exemption once the bug is fixed.
   */
  allowApiError: (status: number, path: string) => void
  /** Fails the test on page errors, console errors and unexpected HTTP errors. */
  healthChecks: void
}

export const test = base.extend<Fixtures>({
  persona: ['social', { option: true }],

  storageState: async ({ persona }, use) => {
    await use(persona ? storageStatePath(persona) : undefined)
  },

  context: async ({ context }, use) => {
    // Its own rate-limit bucket on the backend, see nextClientIp().
    await context.setExtraHTTPHeaders({ 'X-Forwarded-For': nextClientIp() })
    // Only the app under test is reachable: tiles and the geocoder get stubs,
    // any other third party (analytics, Sentry) an empty response.
    await context.route(
      (url) => url.origin !== BASE_URL,
      (route) => {
        const url = route.request().url()
        if (url.startsWith(TILE_HOST)) {
          return route.fulfill({ contentType: 'image/png', body: TILE_PNG })
        }
        if (url.startsWith(PHOTON_HOST)) return fulfillPhoton(route)
        return route.fulfill({ status: 204 })
      }
    )
    await use(context)
  },

  expectedApiErrors: async ({}, use) => {
    await use([])
  },

  expectApiError: async ({ expectedApiErrors }, use) => {
    await use((status, path) => {
      expectedApiErrors.push({ status, path, required: true })
    })
  },

  allowApiError: async ({ expectedApiErrors }, use) => {
    await use((status, path) => {
      expectedApiErrors.push({ status, path, required: false })
    })
  },

  healthChecks: [
    async ({ page, expectedApiErrors }, use) => {
      const problems = watchPage(page, expectedApiErrors)
      await use()
      // A declared error that no longer happens (say, the bug got fixed) must
      // not linger as a stale exemption.
      for (const e of expectedApiErrors.filter((e) => e.required))
        problems.push(`expected http ${e.status} on ${e.path} did not happen`)
      expect(problems, 'page errors, console errors or unexpected HTTP errors').toEqual([])
    },
    { auto: true },
  ],
})

function watchPage(page: Page, expected: ExpectedApiError[]): string[] {
  const problems: string[] = []

  page.on('pageerror', (error) => problems.push(`pageerror: ${error.message}`))

  page.on('console', (msg) => {
    if (msg.type() !== 'error') return
    const text = msg.text()
    // Chromium's echo of an HTTP error status; the response check below
    // judges those (and knows which ones a test expects).
    if (text.startsWith('Failed to load resource: the server responded with a status')) return
    if (allowedConsoleErrors.some((pattern) => pattern.test(text))) return
    problems.push(`console.error: ${text}`)
  })

  page.on('response', (res) => {
    const url = new URL(res.url())
    if (url.origin !== BASE_URL || res.status() < 400) return
    const i = expected.findIndex((e) => e.status === res.status() && url.pathname.includes(e.path))
    if (i < 0) {
      problems.push(`http ${res.status()}: ${res.request().method()} ${url.pathname}`)
      return
    }
    // A required error is used up by its first occurrence; a tolerated one stays.
    if (expected[i]!.required) expected.splice(i, 1)
  })

  page.on('requestfailed', (req) => {
    const url = new URL(req.url())
    if (url.origin === BASE_URL && /\.(js|css)$/.test(url.pathname)) {
      problems.push(`chunk failed: ${url.pathname} (${req.failure()?.errorText})`)
    }
  })

  return problems
}

export { expect }
export type { Page }
