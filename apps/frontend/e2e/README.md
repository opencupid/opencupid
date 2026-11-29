# Frontend e2e suite

Playwright tests for the high-impact user flows, run against the **production
build** in a real browser. Their job is catching frontend regressions after
dependency updates, so they cover what unit tests can't see (real routing,
layout, Leaflet, the component library, the API and WebSocket round trips)
and leave logic and edge cases to Vitest.

Spec and roadmap: [#1779](https://github.com/opencupid/opencupid/issues/1779).

## Running

```bash
pnpm --filter frontend test:e2e         # full suite
pnpm --filter frontend test:e2e:smoke   # @smoke subset (what PR CI runs)
```

Needs the Docker dev services (Postgres, Redis). Playwright builds and starts
its own stack, so it never touches the dev servers or the dev database:

| Piece    | What runs                                                   | Where                   |
| -------- | ----------------------------------------------------------- | ----------------------- |
| Frontend | `vite build` + `vite preview`, proxying `/api` and `/ws`    | `http://localhost:4173` |
| Backend  | `dist/api.js` in `NODE_ENV=test`, `DEV_AUTH_BYPASS_ENABLED` | port 3200               |
| Database | `app_e2e`, reset and seeded on every run (`e2e:serve`)      | dev Postgres container  |
| Redis    | db 1                                                        | dev Redis container     |

All of it is configured in [`env.ts`](./env.ts). For quick iteration, start
that stack yourself once and run with `E2E_REUSE_STACK=1` to skip the build
and reset.

`e2e:serve` runs `prisma migrate reset` on `app_e2e`. A guard
(`apps/backend/prisma/seed/e2e-guard.js`) refuses any other database. Prisma
also blocks the reset when an AI agent runs it, until the user consents.

## Writing tests

- Import `test` and `expect` from [`fixtures.ts`](./fixtures.ts), never from
  `@playwright/test`. The fixtures:
  - log the test in as a seeded **persona** (`social` by default;
    `test.use({ persona: null })` runs logged out);
  - fail the test on any page error, `console.error`, unexpected HTTP error
    response or failed JS/CSS chunk. Declare deliberate API errors with
    `expectApiError(status, path)`; allow known console noise in
    [`allowed-console.ts`](./allowed-console.ts) with a reason;
  - stub map tiles and answer every third-party request with an empty 204.
- Personas live in [`personas.ts`](./personas.ts) and are seeded by
  `apps/backend/prisma/seed/e2e.js`. A test that logs in or out itself gets
  its own persona: a user has one pending login token, and logging out
  would end the session other tests share.
- Selectors: `getByRole` / `getByLabel` with English names first,
  `getByTestId` only for non-semantic hotspots (map, markers, cards). No CSS
  or id selectors, no `waitForTimeout`; ESLint enforces this.
- Assert the journey's outcome (URL, visible result, value after reload), not
  intermediate state. An edge case belongs in a unit test.
- Tag the per-PR subset with `{ tag: '@smoke' }`.
