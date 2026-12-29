# Match Queue Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A full-screen queue where people with dating on smile at or pass on mutually eligible profiles one at a time, nearest first.

**Architecture:** Each viewer/candidate pair has a stored `MatchQueueEntry`. `matchQueue.service.ts` owns every write to that table: an idempotent sync run by BullMQ, plus small functions called inside the smile, pass, message and block transactions. The frontend adds a `matchqueue` feature shown as an overlay in the browse shell, like the browse grid.

**Tech Stack:** Prisma/Postgres, Fastify, BullMQ, Vue 3, Pinia, `@vueuse/core` (`usePointerSwipe`), Vitest. No new dependencies.

**Spec:** `docs/design/match-queue-spec.md`

## Global Constraints

- One pull request per task group below, each from an up-to-date `main`, in order. Each needs a changeset, `pnpm test`, `pnpm type-check` and `pnpm lint` green.
- Format only touched files: `pnpm exec prettier --write <files>`.
- No data in Prisma migrations. The first full sync fills the table.
- No fallbacks or silenced errors.
- No response, live update, label or ordering may hint that a candidate smiled anonymously.
- Distance, activity segment and score never leave the server.
- Swiped smiles are always anonymous; neither smile nor pass asks for confirmation.
- Smile and pass limits: 60 per minute each.
- Email: at least 3 new candidates and at least 7 days since the last one.
- English and Hungarian strings are copied exactly from the spec's Wording table. Any other new user-facing text needs the product owner's approval before commit.

## Review Focus

1. **The last card is swiped and the queue refetches before that smile or pass is saved:** the same person must not reappear. (Task 6)
2. **Someone is blocked while a sync is running:** the block wins; the entry ends up ineligible. (Task 3)
3. **A sideways drag that starts on the photo:** it moves the card and must not also change the photo. (Task 7)
4. **Both people pass each other, then one smiles:** only the person smiled at sees a return, and the smiler's own pass is replaced by the smile. (Task 4)
5. **A smile fails to save after the card has left:** that card returns to the front with an error toast, and later cards are not lost. (Task 6)

## Files

| File                                                                                    | Responsibility                              |
| --------------------------------------------------------------------------------------- | ------------------------------------------- |
| `apps/backend/src/services/matchQueue.service.ts`                                       | all entry writes, reading the queue         |
| `apps/backend/src/services/matchQueueRanking.ts`                                        | pure ordering                               |
| `apps/backend/src/services/matchQueueDigest.service.ts`                                 | who gets the email                          |
| `apps/backend/src/queues/matchQueueQueue.ts`, `workers/matchQueueWorker.ts`             | sync jobs                                   |
| `apps/backend/src/queues/matchQueueDigestQueue.ts`, `workers/matchQueueDigestWorker.ts` | email job                                   |
| `apps/backend/src/api/routes/matchQueue.route.ts`                                       | HTTP                                        |
| `packages/shared/zod/matchQueue/matchQueue.dto.ts`                                      | response types                              |
| `apps/frontend/src/features/matchqueue/`                                                | store, swipe composable, panel, card, intro |

---

## PR 1: anonymous smiles carry no identity (`fix/anonymous-smile-ws-leak`)

### Task 1: Drop the payload from like live updates

**Files:**

- Modify: `packages/shared/zod/dto/websocket.dto.ts:7-8`, `apps/backend/src/api/routes/interaction.route.ts` (`POST` and `PATCH /like/:targetId`)
- Test: `apps/backend/src/__tests__/routes/interaction.route.spec.ts`

**Interfaces:**

- Produces: `{ type: 'ws:new_like' }` and `{ type: 'ws:update_like' }`, neither with a payload. The frontend already ignores the payload (`lib/websocket.ts:72-77`). `ws:new_match` is unchanged.

- [ ] **Step 1: Write failing tests.** For `isAnonymous` true and false, on a new non-matching smile and on an anonymity change:

```ts
expect(broadcastToProfile).toHaveBeenCalledWith(expect.anything(), targetId, {
  type: 'ws:new_like',
})
// PATCH:
expect(broadcastToProfile).toHaveBeenCalledWith(expect.anything(), targetId, {
  type: 'ws:update_like',
})
```

- [ ] **Step 2: Run** `pnpm --filter backend exec vitest run src/__tests__/routes/interaction.route.spec.ts`. Expected: the new tests FAIL because a payload is sent. Update the existing PATCH test that expects one.
- [ ] **Step 3: Implement.** Remove `payload` from both types and both broadcasts; send `ws:new_match` with `likeResult.from` in its own branch.
- [ ] **Step 4: Run** the same command and `pnpm type-check`. Expected: PASS.
- [ ] **Step 5: Commit** with a `patch` changeset for `@opencupid/backend`, and open the PR.

---

## PR 2: pass leaves the other person alone (`fix/pass-keeps-received-smile`)

### Task 2: Pass deletes only the viewer's own smile

**Files:**

- Modify: `apps/backend/src/services/interaction.service.ts` (`pass`), `apps/backend/src/api/routes/interaction.route.ts` (`POST /pass/:targetId`)
- Test: `services/interaction.service.extended.spec.ts`, `routes/interaction.route.spec.ts` under `apps/backend/src/__tests__/`

**Interfaces:**

- Produces: `pass(fromId: string, toId: string): Promise<{ ownLikeRemoved: boolean }>`

- [ ] **Step 1: Write failing tests**

```ts
it('deletes only the smile sent by the person passing', async () => {
  // likedProfile.deleteMany resolves { count: 1 }
  expect(await service.pass('p1', 'p2')).toEqual({ ownLikeRemoved: true })
  expect(txMocks.likedProfile.deleteMany).toHaveBeenCalledWith({
    where: { fromId: 'p1', toId: 'p2' },
  })
})
it('reports no removed smile when there was none' /* count: 0 → ownLikeRemoved: false */)
// route
it('sends the target nothing when no smile was removed' /* broadcastToProfile not called */)
it('sends ws:update_like when the own smile was removed' /* called once, no payload */)
```

- [ ] **Step 2: Run** both spec files. Expected: FAIL. Replace the old test that expects both directions to be deleted.
- [ ] **Step 3: Implement** the signature above; broadcast only when `ownLikeRemoved`. Correct the route's comments, which say pass deletes both smiles and hides the profile from browse.
- [ ] **Step 4: Run** both spec files. Expected: PASS.
- [ ] **Step 5: Commit** with a `patch` changeset for `@opencupid/backend`, and open the PR.

---

## PR 3: the stored queue (`feat/match-queue-storage`)

### Task 3: Table and sync

**Files:**

- Modify: `apps/backend/prisma/schema.prisma`, `apps/backend/src/test-utils/prisma.ts` (add `matchQueueEntry` mocks)
- Create: a migration via `pnpm --filter backend exec prisma migrate dev --name match_queue_entry`, `apps/backend/src/services/matchQueue.service.ts`
- Test: `apps/backend/src/__tests__/services/matchQueue.service.spec.ts`

**Interfaces:**

- Consumes: `areMutuallyCompatible`, `statusFlags` (`profileMatch.service.ts`), `DatingEligibleProfileSchema`, `blocklistWhereClause`.
- Produces:

```ts
type Tx = Prisma.TransactionClient
lockMatchQueue(tx: Tx): Promise<void>
syncProfile(profileId: string): Promise<void>
syncAllDatingProfiles(): Promise<number> // profiles synced
```

```prisma
model MatchQueueEntry {
  viewerId    String
  viewer      Profile   @relation("MatchQueue", fields: [viewerId], references: [id], onDelete: Cascade)
  candidateId String
  candidate   Profile   @relation("MatchQueueCandidate", fields: [candidateId], references: [id], onDelete: Cascade)
  isEligible  Boolean
  addedAt     DateTime  @default(now())
  closedAt    DateTime?
  reopenedAt  DateTime?
  shownAt     DateTime?
  emailedAt   DateTime?

  @@id([viewerId, candidateId])
  @@index([viewerId, isEligible, closedAt])
  @@index([candidateId])
}
```

**Sync rules** (one `prisma.$transaction` per profile; `lockMatchQueue` first, before any read):

- `lockMatchQueue` runs `SELECT pg_advisory_xact_lock(hashtext('match-queue'))`. Blocking takes the same lock, so neither can overwrite the other from stale data.
- Compatible means: both pass `statusFlags`, both parse as `DatingEligibleProfileSchema`, neither blocks the other, and `areMutuallyCompatible(a, b)`.
- Entry viewer→candidate `isEligible` = compatible and the **candidate** is not `isHiddenFromResults`. The two directions can therefore differ.
- "Acted" for viewer→candidate = a `LikedProfile` or `HiddenProfile` row in that direction, or any `Conversation` between the two in any status.
- Create missing entries only for eligible pairs, with `closedAt` set if acted. Update `isEligible` where it changed. Set `closedAt` on open entries that are acted. **Never clear `closedAt`** and never delete an entry. Write only rows that change.
- `syncAllDatingProfiles` covers profiles with dating on plus viewers who still have an eligible entry, one at a time.

- [ ] **Step 1: Write failing tests**, one per line:
  - creates an entry in each direction for a compatible pair, open and eligible
  - a hidden candidate gets a queue but is not eligible in others' queues
  - a pair that differs only in an empty `prefKids` follows `areMutuallyCompatible`
  - turning dating off sets `isEligible` false both ways and deletes nothing; turning it on restores it with `addedAt`, `shownAt` and `emailedAt` untouched
  - a new entry for an already smiled-at, passed or messaged pair starts closed
  - an open entry with a later smile is closed; a closed one without a smile stays closed
  - a blocked pair and an admin-blocked user are ineligible
  - `$queryRaw`/`$executeRaw` for the lock is called before any other query (Review Focus 2)
  - a second run writes nothing
- [ ] **Step 2: Run** `pnpm --filter backend exec vitest run src/__tests__/services/matchQueue.service.spec.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Add the model and migration; implement the three functions.** Select only the fields needed, no images.
- [ ] **Step 4: Run** the spec. Expected: PASS.
- [ ] **Step 5: Check against the dev database:** run `syncAllDatingProfiles()` once from a scratch `tsx` script, then `SELECT count(*), count(*) FILTER (WHERE "isEligible" AND "closedAt" IS NULL) FROM "MatchQueueEntry"`. Expected: a median near 21 offered per viewer. Investigate a large difference before continuing.
- [ ] **Step 6: Commit.**

### Task 4: Keep entries right when people act

**Files:**

- Modify: `matchQueue.service.ts`; `interaction.service.ts` (`like`, `pass`); `messaging.service.ts` (`resolveConversation`, where `wasCreated` is true); `profile.service.ts` (`blockProfile`)
- Test: `matchQueue.service.spec.ts`, `interaction.service*.spec.ts`, `messaging.service.spec.ts`, `profile.service.spec.ts`

**Interfaces:**

- Produces, all in `matchQueue.service.ts`, all taking the caller's transaction:

```ts
closeEntry(tx: Tx, viewerId: string, candidateId: string): Promise<void> // open entries only
closePair(tx: Tx, aId: string, bId: string): Promise<void>
disablePair(tx: Tx, aId: string, bId: string): Promise<void> // isEligible = false both ways
reopenAfterSmile(tx: Tx, fromId: string, toId: string): Promise<boolean>
```

`reopenAfterSmile` acts on the entry with viewer `toId` and candidate `fromId`. It needs: `reopenedAt` null, a `HiddenProfile` from `toId` to `fromId`, and no conversation between them. It then deletes that `HiddenProfile`, sets `reopenedAt` to now, and clears `closedAt` and `shownAt`. Otherwise it changes nothing and returns false.

- [ ] **Step 1: Write failing tests**
  - `like` closes the sender's entry; for a new smile it calls `reopenAfterSmile(tx, fromId, toId)`; for a repeated smile or `updateLike` it does not
  - `pass` closes the viewer's entry
  - pass → smile → returns; pass again → take back → smile again → does not return
  - smile, then the recipient passes: no return
  - no return when a conversation exists
  - both passed each other, then A smiles: B's entry reopens, A's own pass is gone, A's entry stays closed (Review Focus 4)
  - a new conversation closes both entries; an existing one changes nothing
  - `blockProfile` takes `lockMatchQueue`, connects the block and calls `disablePair` in one transaction
- [ ] **Step 2: Run** the four spec files. Expected: FAIL.
- [ ] **Step 3: Implement.** Existing specs stub `tx` objects by hand, so mock `matchQueue.service` in those files.
- [ ] **Step 4: Run** the four spec files. Expected: PASS.
- [ ] **Step 5: Commit.**

### Task 5: Sync jobs and triggers

**Files:**

- Create: `apps/backend/src/queues/matchQueueQueue.ts`, `apps/backend/src/workers/matchQueueWorker.ts`
- Modify: `registerWorkers.ts`, `worker.ts`, the Bull Board queue list in `plugins/bull-board`, `docs/PRIVACY.md`, and the call sites below
- Test: `__tests__/queues/matchQueueQueue.spec.ts`, `__tests__/workers/matchQueueWorker.spec.ts`, `registerWorkers.spec.ts`, the affected route and service specs

**Interfaces:**

- Produces:

```ts
export type MatchQueueJobData = { profileId?: string } // absent = everyone
export const matchQueueQueue: Queue<MatchQueueJobData> // name 'match-queue-sync'
export async function enqueueMatchQueueSync(profileId: string): Promise<void> // job 'sync-profile'
export async function registerMatchQueueSyncJob(): Promise<void> // '30 3 * * *', after the 03:00 distill
export async function processMatchQueueSyncJob(job: Job<MatchQueueJobData>): Promise<void>
```

Call `enqueueMatchQueueSync` after the change commits, at: `profile.route.ts` `POST /me`, `updateProfile`, `PATCH /me/dating-prefs`, `PATCH /scopes`, `POST /:id/unblock`; `admin.route.ts` user update when `isBlocked` is set (using the user's profile id) and `PATCH /profiles/:id`; `image.service.ts` after each of the four transactions that call `syncProfileHasFace`.

- [ ] **Step 1: Write failing tests:** the worker calls `syncProfile` with an id and `syncAllDatingProfiles` without one; the cron pattern is `30 3 * * *`; each call site enqueues the right profile id on success and nothing on failure.
- [ ] **Step 2: Run** the affected specs. Expected: FAIL.
- [ ] **Step 3: Implement**, following `activityQueue.ts` and `activityWorker.ts`. Do not add job deduplication: a change made while a job runs needs its own run.
- [ ] **Step 4: Document** in `docs/PRIVACY.md`: what the table stores, that it is deleted with the account, and that a person who passed can infer who sent an anonymous smile when that person returns.
- [ ] **Step 5: Run** `pnpm test` and `pnpm type-check`. Expected: PASS.
- [ ] **Step 6: Commit** with a `minor` changeset for `@opencupid/backend`, and open the PR. After release, trigger one run without a profile id from Bull Board to fill the table, or wait for 03:30.

---

## PR 4: API and queue screen (`feat/match-queue-screen`)

### Task 6: API and store

**Files:**

- Create: `packages/shared/zod/matchQueue/matchQueue.dto.ts`, `matchQueueRanking.ts`, `matchQueue.route.ts`, `apps/frontend/src/features/matchqueue/stores/matchQueueStore.ts`, and a spec for each
- Modify: `packages/shared/zod/apiResponse.dto.ts`, `apps/backend/src/api/index.ts` (prefix `/match-queue`), `matchQueue.service.ts`, `interaction.route.ts` (`RATE_LIMIT_LIKE_OR_PASS = 60`)

**Interfaces:**

```ts
// shared
MatchQueueItemSchema = z.object({ profile: PublicProfileSchema, smiledAtMe: z.boolean() })
type MatchQueueResponse = ApiSuccess<{ items: MatchQueueItem[] }>
type MatchQueueStatusResponse = ApiSuccess<{ hasNew: boolean }>

// matchQueueRanking.ts
W_QUEUE_DIST = 0.7; W_QUEUE_ACT = 0.3
interface QueueRankInput { id: string; distanceKm: number | null; segment: ActivitySegment }
rankQueue(inputs: QueueRankInput[]): string[] // ids; null distance = proximity 0

// matchQueue.service.ts
getQueue(viewerId: string, locale: string): Promise<MatchQueueItem[]> // best 50
hasNew(viewerId: string): Promise<boolean> // offered and shownAt null
markShown(viewerId: string, candidateId: string): Promise<void> // first time only

// matchQueueStore.ts
state: { items: MatchQueueItem[]; isLoading: boolean; isCaughtUp: boolean; hasNew: boolean }
load(): Promise<StoreResponse<void>>
refreshStatus(): Promise<void>
smile(item: MatchQueueItem): Promise<StoreResponse<InteractionEdgePair>> // sendLike(id, true)
pass(item: MatchQueueItem): Promise<StoreResponse<void>>
markShown(profileId: string): Promise<void>
```

- [ ] **Step 1: Write failing backend tests**
  - `rankQueue`: active at 25 km beats dormant at 5 km; dormant at 5 km beats active at 100 km; ties order by id; null distance ranks by activity
  - `getQueue` returns only eligible, open entries; `smiledAtMe` is true for a named smile and **false for an anonymous one**; the items contain no distance, segment or score; restricted photos are included; anyone missing from `getProfilesPublicByIds` is left out
  - the three routes authenticate and use `req.session.profileId`; `GET /` and `/status` return 403 when the viewer's dating is off
- [ ] **Step 2: Run** them. Expected: FAIL.
- [ ] **Step 3: Implement the backend.** Reuse `proximity`, `ACTIVITY_WEIGHT` and `SEGMENT_WITHOUT_SUMMARY` from `browseRanking.service.ts`, `haversineKm`, `getProfilesPublicByIds(..., { includeRestricted: true })` and `mapProfileToPublic(raw, true, locale, true)`. Limits: 60 per minute for `shown`, 25 for the two reads.
- [ ] **Step 4: Run** them. Expected: PASS.
- [ ] **Step 5: Write failing store tests**
  - `smile` and `pass` remove the item at once; on failure it goes back to the front and the remaining items keep their order (Review Focus 5)
  - emptying the queue reloads only after every pending smile and pass has settled; `isCaughtUp` becomes true only when that reload is empty (Review Focus 1)
  - a failed reload leaves `isCaughtUp` false
  - logout resets the store; `ws:new_like` must not refresh the status, because the timing would point at an anonymous smiler
- [ ] **Step 6: Implement the store**, calling `useInteractionStore` for smile and pass so received smiles and matches stay in step.
- [ ] **Step 7: Run** the store spec. Expected: PASS. **Commit.**

### Task 7: The screen

**Files:**

- Create in `apps/frontend/src/features/matchqueue/`: `composables/useSwipeCard.ts`, `components/MatchQueuePanel.vue`, `MatchQueueCard.vue`, `MatchQueueIntro.vue`, and a spec for each
- Modify: `router/index.ts` (`browseRoute('matches', 'MatchQueue')`), `BrowseProfiles.vue`, `ImageCarousel.vue`, `ProfileContent.vue`, `packages/shared/i18n/en.json`, `hu.json`

**Interfaces:**

```ts
type SwipeOutcome = 'smile' | 'pass'
useSwipeCard(target: Ref<HTMLElement | null>, onCommit: (o: SwipeOutcome) => void): {
  offsetX: Ref<number>
  isDragging: Ref<boolean>
  wasDragged: Ref<boolean> // true until the click after a drag has passed
}
// commits at 100 px; otherwise offsetX returns to 0

MatchQueueCard   props { item: MatchQueueItem }  emits smile, pass
MatchQueuePanel  emits close
ImageCarousel, ProfileContent  new prop photoNavigation?: 'swipe' | 'tap' (default 'swipe')
```

i18n keys under `match_queue`: `title`, `intro_title`, `intro_button`, `empty_title`, `empty_text`, `empty_button`, with the spec's texts. Reuse `interactions.anonymous_like_explanation`, `they_liked_you`, `pass_button_title`, `send_a_like`, `like_error`, `you_smiled_at`.

- [ ] **Step 1: Write failing tests**
  - swipe: 100 px right commits smile, left commits pass, 99 px springs back; a mostly vertical move does nothing
  - carousel in `tap` mode: right half shows the next photo, left half the previous, no full-screen view, touch dragging off; `swipe` mode is unchanged
  - a drag starting on the photo moves the card and does not change the photo (Review Focus 3)
  - card: "They smiled at you" only when `smiledAtMe`; the two buttons have accessible names; no message button
  - panel: marks the front card shown once; arrow keys act, but not while the intro or match pop-up is open; a match opens `MatchPopup`, otherwise the toast appears; an error shows `like_error`; empty state only when `isCaughtUp`
  - intro shows once per device (`useLocalStorage('match-queue-intro-seen', false)`) and contains the exact message
  - `/matches` with dating off redirects to `MeDating` once the owner profile has loaded
- [ ] **Step 2: Run** `pnpm --filter frontend exec vitest run src/features/matchqueue src/features/publicprofile src/features/browse`. Expected: FAIL.
- [ ] **Step 3: Implement.** Use `usePointerSwipe` with `touch-action: pan-y`. Mount the panel in `BrowseProfiles.vue` like `BrowseGridPanel`, covering the whole map region at every width, with the card at most `26rem` wide. Skip the fly-off animation under `usePreferredReducedMotion`. Track the existing `interaction-create-like` and `interaction-pass` events with `source: 'queue'`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Check in a real browser** via the chrome-devtools MCP, at phone and desktop widths, light and dark: vertical scroll versus swipe, photo taps, keyboard, a match, the empty state, and a viewer without a face photo (blurred photos).
- [ ] **Step 6: Commit** with `minor` changesets for backend and frontend, and open the PR. Nothing links to `/matches` yet.

---

## PR 5: entry button and dot (`feat/match-queue-entry`)

### Task 8: Button beside inbox and profile

**Files:**

- Modify: `OwnerDrawerControls.vue`, `BrowseProfiles.vue`; add `nav.matches` with the approved title texts
- Create: `apps/frontend/src/features/browse/components/__tests__/OwnerDrawerControls.spec.ts`, `apps/frontend/e2e/specs/match-queue.spec.ts`

**Interfaces:**

- Consumes: `matchQueueStore.hasNew`, `refreshStatus()`. Produces the emit `open:matches`.

- [ ] **Step 1: Write failing tests:** the button renders only when the owner profile has dating on; `NotificationDot` follows `hasNew`; a click emits `open:matches`; the status loads when the shell activates and when the queue closes, and never with dating off.
- [ ] **Step 2: Run** the spec. Expected: FAIL.
- [ ] **Step 3: Implement**, using the existing smiling-face icon.
- [ ] **Step 4: Run** the spec. Expected: PASS.
- [ ] **Step 5: Add an e2e spec** following `apps/frontend/e2e/README.md`: open the queue, dismiss the intro, smile at one person, pass on another, reload, and see neither again. Resetting the e2e stack needs the user's consent for each run.
- [ ] **Step 6: Commit** with a `minor` changeset for the frontend, and open the PR.

---

## PR 6: the email (`feat/match-queue-email`)

### Task 9: Digest service, job and email type

**Files:**

- Create: `matchQueueDigest.service.ts`, `matchQueueDigestQueue.ts`, `matchQueueDigestWorker.ts`, and a spec for each
- Modify: `notifier.service.ts`, `registerWorkers.ts`, the Bull Board queue list, `en.json`, `hu.json`

**Interfaces:**

```ts
MIN_NEW_CANDIDATES = 3; MIN_DAYS_BETWEEN = 7
sendMatchQueueDigests(run: {
  runDate: string; now?: Date; dryRun?: boolean; profileIds?: string[]
  onRecipient?: (profileId: string, count: number) => Promise<void> | void
}): Promise<number>
registerMatchQueueDigestJob(): Promise<void> // '0 9 * * *'
// notifier type 'match_queue_digest': { path: string; count: number }, scope 'reminders', bulk
```

Counted entries: `isEligible`, and `closedAt`, `shownAt`, `emailedAt` and `reopenedAt` all null. The last email is the viewer's latest `emailedAt` on any entry. Recipients have dating on, pass `statusFlags`, have an active user account and have granted `reminders`.

- [ ] **Step 1: Agree the remaining texts with the product owner.** Proposed:

| Key                                           | English                                                                                 | Hungarian                                                                   |
| --------------------------------------------- | --------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| `emails.match_queue_digest.contentBody`       | Hey there, {count} new people match what you're looking for on {siteName}. Take a look! | Szia, {count} új hozzád illő ember van a {siteName} oldalán. Nézd meg őket! |
| `emails.match_queue_digest.callToActionLabel` | See who's new                                                                           | Megnézem az újakat                                                          |
| unsubscribe label for `reminders`             | Stop reminder emails                                                                    | Leiratkozás az emlékeztető levelekről                                       |

- [ ] **Step 2: Write failing tests**
  - 2 new: nothing; 3 new: one email with `count: 3`
  - 6 days since the last: nothing; 7 days: sent
  - shown, emailed, closed, ineligible and reopened entries are not counted
  - `reminders` off or dating off: nothing
  - after sending, exactly the counted entries have `emailedAt`; a dry run writes and sends nothing
  - the subject contains the count; the link is `/magic-link` with a 72-hour token and `redirect=/matches`
- [ ] **Step 3: Run** the specs. Expected: FAIL.
- [ ] **Step 4: Implement**, following `nearbyDigest.service.ts` and its worker: dispatch first, then set `emailedAt`; `dedupSuffix: runDate`; dispatch key per user. Pass `args` to the subject translation. Rename the label key to `emails.unsubscribe_link_reminders`.
- [ ] **Step 5: Run** the specs, `pnpm test` and `pnpm type-check`. Expected: PASS. View one email in Mailpit in each language.
- [ ] **Step 6: Commit** with `registerMatchQueueDigestJob()` left out of `worker.ts`, a `minor` changeset for the backend, and open the PR.

### Task 10: Switch the email on (`feat/match-queue-email-schedule`)

- [ ] **Step 1: After release, ask the product owner** to run `{ "dryRun": true }` from Bull Board and check the number of recipients, then `{ "profileIds": [...] }` for a few test accounts.
- [ ] **Step 2: With their approval,** add `registerMatchQueueDigestJob()` to `worker.ts` with a changeset, in its own PR. The first 09:00 UTC run is the launch announcement to most dating users.
