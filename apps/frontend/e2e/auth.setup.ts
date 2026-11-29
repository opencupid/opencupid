import { test as setup } from '@playwright/test'
import { loginViaApi } from './auth'
import { personas, sessionPersonas, storageStatePath } from './personas'

// One session per persona, shared read-only by every test that runs as it.
// Tests that end a session (logout) log in on their own instead.
for (const persona of sessionPersonas) {
  setup(`log in as ${persona}`, async ({ request }) => {
    await loginViaApi(request, personas[persona].email)
    await request.storageState({ path: storageStatePath(persona) })
  })
}
