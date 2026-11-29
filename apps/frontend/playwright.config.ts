import process from 'node:process'
import { defineConfig, devices } from '@playwright/test'
import { BACKEND_PORT, BASE_URL, FRONTEND_PORT, GEOIP_STUB_PORT, stackEnv } from './e2e/env'

// See apps/frontend/e2e/README.md for how the e2e stack is put together.
export default defineConfig({
  testDir: './e2e',
  outputDir: './e2e/.tmp/test-results',
  timeout: 30_000,
  expect: { timeout: 5_000 },
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  // The suite shares one seeded database; specs keep to their own personas
  // and data, so they can run in parallel.
  fullyParallel: true,
  reporter: process.env.CI
    ? [['failures'], ['html', { open: 'never', outputFolder: 'e2e/.tmp/report' }], ['github']]
    : [['list'], ['html', { open: 'never', outputFolder: 'e2e/.tmp/report' }]],

  use: {
    baseURL: BASE_URL,
    locale: 'en-US',
    timezoneId: 'Europe/Berlin',
    trace: 'retain-on-failure-and-retries',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },

  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    {
      name: 'desktop',
      testDir: './e2e/specs',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } },
      dependencies: ['setup'],
    },
  ],

  // The stack under test: production frontend build + backend in NODE_ENV=test
  // against a freshly reset app_e2e database. E2E_REUSE_STACK=1 reuses a stack
  // already running on these ports (never the dev servers, which use others).
  webServer: [
    {
      name: 'geoip-stub',
      command: 'node e2e/stubs/geoip-server.mjs',
      port: GEOIP_STUB_PORT,
      env: stackEnv,
      reuseExistingServer: !!process.env.E2E_REUSE_STACK,
    },
    {
      name: 'backend',
      command: 'pnpm --filter backend build && pnpm --filter backend e2e:serve',
      url: `http://localhost:${BACKEND_PORT}/api/app/version`,
      env: stackEnv,
      timeout: 240_000,
      reuseExistingServer: !!process.env.E2E_REUSE_STACK,
      stdout: 'pipe',
    },
    {
      name: 'frontend',
      command: `pnpm build-only && pnpm exec vite preview --port ${FRONTEND_PORT} --strictPort`,
      url: BASE_URL,
      env: stackEnv,
      timeout: 300_000,
      reuseExistingServer: !!process.env.E2E_REUSE_STACK,
    },
  ],
})
