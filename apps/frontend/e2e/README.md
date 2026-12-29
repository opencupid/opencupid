# Frontend e2e suite

Playwright tests for the high-impact user flows, run against the **production
build** in a real browser. Their job is catching frontend regressions after
dependency updates, so they cover what unit tests can't see (real routing,
layout, Leaflet, the component library, the API and WebSocket round trips)
and leave logic and edge cases to Vitest.

Spec and roadmap: [#1779](https://github.com/opencupid/opencupid/issues/1779).

## Running

```bash
pnpm --filter frontend test:e2e         # full suite (what the E2E workflow runs on main)
pnpm --filter frontend test:e2e:smoke   # @smoke subset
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
    response or failed JS/CSS chunk. Declare an error the test provokes, or
    a known bug causes, with `expectApiError(status, path)`: it must then
    happen, so the exemption can't outlive a fix. A known bug that only
    sometimes causes one (a race) gets `allowApiError` and an issue link.
    Allow known console noise in [`allowed-console.ts`](./allowed-console.ts)
    with a reason;
  - stub map tiles and the Photon geocoder (`stubs/geocoder.ts`), and answer
    every other third-party request with an empty 204. The backend's GeoIP
    lookup goes to `stubs/geoip-server.mjs` (everyone is in Berlin).
- Personas live in [`personas.ts`](./personas.ts) and are seeded by
  `apps/backend/prisma/seed/e2e.js`. A test that logs in or out itself gets
  its own persona: a user has one pending login token, and logging out
  would end the session other tests share. Onboarding tests register a
  fresh user each.
- The seed's neighbourhood (Berlin Mitte) holds exactly what the map and
  grid specs count on: 16 neighbours in a 1 km grid, the `social` and
  `dating` personas, and a post, an event, a community and another post
  over 1 km outside the grid, so each gets its own marker at the map's
  maximum zoom (12). The grid lists 24 results per page in random order, so
  keep that area under 24 items. Users nobody looks for live in Hamburg.
- The `queue` persona has a match queue of 6 people, who are on nobody's map.
  The stack runs no worker, so the seed creates the queue entries itself.
  Smiles and passes last until the next reset: the spec takes whoever is in
  front and uses up 2 people per attempt. With `E2E_REUSE_STACK=1` nothing is
  reset, so repeated runs use up the candidates and the spec then fails.
- Map markers are buttons named after the person or the content; off-screen
  markers stay in the DOM, so assert `toBeInViewport()` rather than
  visibility.
- Selectors: `getByRole` / `getByLabel` with English names first,
  `getByTestId` only for non-semantic hotspots (map, markers, cards). No CSS
  or id selectors, no `waitForTimeout`; ESLint enforces this.
- Assert the journey's outcome (URL, visible result, value after reload), not
  intermediate state. An edge case belongs in a unit test.
- Tag the per-PR subset with `{ tag: '@smoke' }`.
