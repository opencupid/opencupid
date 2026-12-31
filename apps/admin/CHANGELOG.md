# @opencupid/admin

## 0.113.0

## 0.112.0

### Patch Changes

- bfc91fb: Dashboard detail charts now open on the last 7 days instead of the last 72 hours.

## 0.111.0

### Minor Changes

- b9558a5: Admins can block individual posts, events and communities with a reason, which the author sees in My posts

## 0.110.0

## 0.109.0

## 0.108.1

## 0.108.0

## 0.107.1

## 0.107.0

## 0.106.0

## 0.105.1

## 0.105.0

## 0.104.0

## 0.103.2

### Patch Changes

- 90c3ce3: Update Vue, zod, i18next backends and other runtime dependencies within their current majors to fix security advisories (#1696)
- fc7a659: Declare shared dependency versions once in a pnpm catalog (#1696)
- 9bac59d: Update Vite, Vitest and build tooling within their current majors to fix security advisories (#1696)

## 0.103.1

## 0.103.0

## 0.102.0

## 0.101.0

## 0.100.0

## 0.99.0

### Minor Changes

- e9572f3: Unify email opt-in flags into one EmailPreference table with notifications, reminders and newsletter scopes; add a reminder-emails setting; remove the unused Listmonk subscribers endpoint

## 0.98.0

### Minor Changes

- 1e9bfc4: Add a Statistics page to the admin app: age, gender, family situation and dating matches of the member base
- 4a711f1: Admin user detail: show email (incl. nearby signup) and push notification opt-in flags; drop Phone and Roles rows

## 0.97.1

## 0.97.0

### Minor Changes

- ede379e: Profiles page: keep the sort order in the URL (`?sort=`) so it survives a reload, and refresh the list every 10 seconds while the browser tab is visible (pausing when hidden, refreshing immediately when it becomes visible again)

## 0.96.0

### Patch Changes

- 9dfc1ae: Drop the unused `Profile.isBlocked` column; blocking is `User.isBlocked` only. The admin profile panel no longer shows a "Blocked" row that always read "No".

## 0.95.0

## 0.94.0

## 0.93.0

### Minor Changes

- 65f01d4: Admin profile Activity tab: 7-day KPI tiles with sparklines for conversations, messages, likes and matches, stacked by sent/received and initiated/joined, plus an all-time totals section
- c3cbab8: Compact admin profile table: drop Gender/Dating columns, show dating as a heart next to the segment tag, render hasFace as a tag and Created as a relative date

### Patch Changes

- 398ef31: Fix admin modals (profile detail, tags, messages, dashboard drill-down, send message) not closing on Esc until clicked inside

## 0.92.0

## 0.91.0

## 0.90.2

## 0.90.1

## 0.90.0

### Minor Changes

- 8b2a117: Admin profiles table: drop Social/Active columns, show segment badge and face icon next to name, add relative Last active column, Profile link button, and a sort dropdown (date created / last active). Profile detail modal gains an Activity tab with conversation, message, like and match counts. The standalone Activity page and its `GET /admin/activity` endpoint are removed; the Signups and Daily Active KPIs now open hourly/daily drill-down charts like Interactions and Messages.

## 0.89.0

## 0.88.0

### Minor Changes

- b9ab0d5: Add an Activity page to the admin app listing profiles by last seen, with messages sent/received, likes sent, face and dating flags; the Daily Active KPI now links to it

## 0.87.0

## 0.86.0

### Minor Changes

- 00c903d: Add an Exit surveys page to the admin app with a per-reason pie chart and summary, and a filterable list of answers

## 0.85.1

## 0.85.0

## 0.84.0

### Minor Changes

- d6a7b0a: Admin profile detail: photo review row with hasFace halos, hover previews and a manual profile hasFace override

### Patch Changes

- 67328f1: Admin tag submitter filter: show each submitter's tag count and label submitters without a public name

## 0.83.0

### Minor Changes

- 178eb1f: Admin tag editor: update rows in place after edits instead of reloading the table, show who submitted user-created tags with a link to their profile, and add a submitter filter

## 0.82.0

## 0.81.0

## 0.80.1

## 0.80.0

### Minor Changes

- 0a16b7d: Block/Unblock button on the admin User tab; blocking a user now logs them out everywhere

## 0.79.0

## 0.78.1

## 0.78.0

### Minor Changes

- ebbb0e7: Add a Profile button to the admin profile detail modal that opens the public profile on the public site in a new window

## 0.77.0

### Minor Changes

- d987007: Profile Detail: add an admin flag even when a system or heuristic flag is active, and label each flag with its origin (#1547)

## 0.76.1

## 0.76.0

## 0.75.2

## 0.75.1

## 0.75.0

## 0.74.0

## 0.73.1

## 0.73.0

## 0.72.1

## 0.72.0

## 0.71.0

### Minor Changes

- 690c333: Make the admin Profile Detail User panel's Language and Origin fields editable, with options populated dynamically (supported locales from the shared i18n config, origin domains from distinct existing values) instead of hardcoded.

## 0.70.0

### Minor Changes

- d218b81: Link the Signups and Daily Active dashboard KPI cards to the Profiles list page
- 5b02d04: Consolidate the admin Users view into Profiles: the Users menu item and page are removed. The Profiles page gains a "Not onboarded (N)" tab listing users without a profile, and the profile detail modal gains Profile/User tabs — the User tab shows the user record with editable Active/Blocked flags (loaded lazily on first open). The `/admin/profiles` search now also matches user email, phone number, and user ID, and `GET /admin/users` is a leaner list endpoint with a `hasProfile` filter.

## 0.69.3

## 0.69.2

## 0.69.1

## 0.69.0

## 0.68.0

### Minor Changes

- 8129e01: Render admin dashboard Messages and Interactions detail charts as stacked columns.

## 0.67.1

## 0.67.0

## 0.66.0

## 0.65.0

## 0.64.0

## 0.63.1

## 0.63.0

### Minor Changes

- a6c8853: Bump Node runtime baseline from 22 to 24. Updates Dockerfile base images,
  GitHub Actions matrices, devcontainer image, `@tsconfig/node22` →
  `@tsconfig/node24`, and `@types/node` to 24.x across the workspace. Held
  back from the latest 25.x line because Node 24 is the current LTS.

### Patch Changes

- a6c8853: Bump patch and minor versions across the monorepo (Renovate-style catch-up):
  vue 3.5.34, vitest 4.1.5, fastify 5.8.5, @sentry/_ 10.52, axios 1.16,
  bullmq 5.76.6, prettier 3.8.3, eslint 10.3.0, typescript-eslint 8.59.2,
  @vueuse/_ 14.3.0, @playwright/test 1.59.1, dompurify 3.4.2, dotenv 17.4.2,
  ioredis 5.10.1, sass 1.99.0, ws 8.20.0, `zod-prisma-types` 3.3.11
  (emits zod-v4 syntax, paired with the zod 4 migration in this stack),
  plus other patch bumps. No major versions.

## 0.62.0

### Minor Changes

- 076f790: Bump Node runtime baseline from 22 to 24. Updates Dockerfile base images,
  GitHub Actions matrices, devcontainer image, `@tsconfig/node22` →
  `@tsconfig/node24`, and `@types/node` to 24.x across the workspace. Held
  back from the latest 25.x line because Node 24 is the current LTS.

### Patch Changes

- e4b5b5f: Bump patch and minor versions across the monorepo (Renovate-style catch-up):
  vue 3.5.34, vitest 4.1.5, fastify 5.8.5, @sentry/_ 10.52, axios 1.16,
  bullmq 5.76.6, prettier 3.8.3, eslint 10.3.0, typescript-eslint 8.59.2,
  @vueuse/_ 14.3.0, @playwright/test 1.59.1, dompurify 3.4.2, dotenv 17.4.2,
  ioredis 5.10.1, sass 1.99.0, ws 8.20.0, plus other patch bumps. No major
  versions; `zod-prisma-types` held at 3.2.4 (3.3.x emits zod-v4 syntax).
  Also drops the unused `@google-cloud/translate` backend dependency.

## 0.61.0

### Minor Changes

- 3db11af: Add dashboard drill-down modal for Interactions and Messages KPIs. Clicking
  the KPI card opens a modal with detailed bar charts (likes / anonymous /
  matches for interactions; messages sent / new conversations for messages)
  across a configurable timeline (24h / 72h / 7d, default 72h), backed by a new
  `/admin/stats/breakdown` endpoint with hourly or daily buckets.

## 0.60.0

### Minor Changes

- b21b661: Redesign admin dashboard with uniform KPI + mini-chart cards. Removes the
  unused Total Users / Total Profiles tiles and folds the standalone Daily
  Signups / Daily Active bar charts into the KPI cards. Adds daily series for
  blocked users and reported profiles to `/admin/stats/daily`.

## 0.59.3

## 0.59.2

### Patch Changes

- 2f1033e: Allow searching admin user list by user ID

## 0.59.1

## 0.59.0

## 0.58.0

### Patch Changes

- 0b900d2: Disable browser auto-translation to prevent crash on Chrome iOS when a Hungarian user landed on the app and Chrome's translator wrapped Vue-rendered text nodes in `<font>` tags, causing Vue's renderer to recurse infinitely.

## 0.57.0

### Minor Changes

- 9f44887: Move welcome message content from i18n into a new `MessageTemplate` database table so site operators can edit it from the admin UI under Messages without a deploy.

## 0.56.0

### Patch Changes

- 897f2a9: Require email at registration; remove phone-only auth path. Migrates existing phone-only users to placeholder emails (`<userId>@phone.migrated.local`).

## 0.55.4

### Patch Changes

- 19eacdd: Block public access to \*.map files via nginx; sourcemaps remain in image for Sentry upload only.

## 0.55.3

## 0.55.2

## 0.55.1

### Patch Changes

- 54177e8: Store `ProfileTrustFlag.evidence` as plain text instead of `Json`. The Json column emitted by #1368 caused zod-prisma-types to ship a runtime `import { Prisma } from '@prisma/client'` in the shared zod barrel, breaking the frontend Vite build. Plain text restores the type-only import; the audit blob shapes were vestigial (single-string contents in two of three reasons; `sampleConversationIds` written but never read).

## 0.55.0

### Minor Changes

- 96b42f4: Expose profile-trust quarantine in the admin GUI: new Moderation page listing currently-flagged profiles, manual flag/clear flow from the ProfilesPage detail modal, table-warning row indicator for flagged profiles, and a `clearedBy` column on `ProfileTrustFlag` for symmetric audit. Workers leave admin-set flags immune to the 24h auto-clear (filter on `flaggedBy` prefix).

## 0.54.0

### Minor Changes

- dbc0427: Admin: bulk in-app message to selected profiles from the Profiles page

## 0.53.4

### Patch Changes

- 377e55b: feat(admin): Daily Active chart + bar charts for interactions/matches/messages
- df4775b: Admin dashboard: replace Daily Logins chart with Daily Active (from `lastSeenAt`); switch Interactions/Matches/Messages to bar charts.

## 0.53.3

## 0.53.2

### Patch Changes

- 8e5e7c0: Expose `User.originDomain` and `User.language` in the admin UI — a new `Origin` column in the users table (last data column, before action buttons) and two new rows (`Language`, `Origin`) in the user detail modal. Backend `/admin/users` list endpoint now returns both fields; `/admin/users/:id` adds `originDomain` (already had `language`).

## 0.53.1

## 0.53.0

## 0.52.1

### Patch Changes

- c73faf7: Add responsive mobile sidebar with offcanvas navigation

## 0.52.0

## 0.51.0

## 0.50.0

## 0.49.0

### Minor Changes

- 86042f7: refactor: replace nginx ingress with Traefik v3 reverse proxy (#1293)
- 5a8c4a2: Add segment and origin filters, infinite scroll, and result count to admin Profiles, Users, and Tags pages (#1261)

## 0.48.0

## 0.47.0

## 0.46.1

## 0.46.0

## 0.45.1

## 0.45.0

### Minor Changes

- e004f68: Add Bull Board queue monitoring dashboard, accessible from the admin sidebar at /bull-board

## 0.44.1

## 0.44.0

### Minor Changes

- b5e2075: Add interaction, match & message line charts to admin dashboard and lastLoginAt column to users table

## 0.43.0

## 0.42.2

## 0.42.1

## 0.42.0

## 0.41.1

## 0.41.0

## 0.40.2

## 0.40.1

## 0.40.0

## 0.39.3

## 0.39.2

## 0.39.1

## 0.39.0

## 0.38.0

## 0.37.0

## 0.36.1

## 0.36.0

## 0.35.2

## 0.35.1

## 0.35.0

## 0.34.0

## 0.33.1

## 0.33.0

## 0.32.1

## 0.32.0

## 0.31.0

## 0.30.0

### Patch Changes

- f3203a7: Fix Docker build by copying patches directory before pnpm install

## 0.29.0

## 0.28.0

## 0.27.0

## 0.26.0

## 0.25.0

## 0.24.0

### Patch Changes

- 5aac8b5: Add dev-inspector-mcp Vite plugin for AI-powered visual debugging in dev mode

## 0.23.1

## 0.23.0

## 0.17.2

### Patch Changes

- f07d5f0: Fix production build - share vite.common

## 0.17.1

### Patch Changes

- 77b43d9: Dev server cleanups
