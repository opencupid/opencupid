# Interaction Inbox Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The server decides what is in the inbox, and the client displays one list with one "seen" flow and one dating `stage`.

**Architecture:** New inbox endpoints are added over the existing `LikedProfile` table, the frontend moves to them, then the old endpoints go. Every commit leaves both apps working together.

**Tech Stack:** Fastify, Prisma, Zod, Vue 3, Pinia, Vitest.

**Spec:** [interaction-inbox-spec.md](interaction-inbox-spec.md)

## Global Constraints

- Work on branch `interaction-inbox-api`. Never commit to `main`.
- No change to `schema.prisma`, no migration, no compatibility routes, no new fallback values.
- An anonymous sender must not be identifiable from a profile, `stage`, id or WebSocket payload.
- No new or changed user-facing text. Existing i18n keys are reused.
- Format only touched files: `pnpm exec prettier --write <files>`.
- Rate limits per minute: `GET /inbox` 25, `POST /inbox/seen` 30, `PATCH /inbox/:id/hide` 10.
- Test commands: `pnpm --filter backend exec vitest run <file>` and `pnpm --filter frontend exec vitest run <file>`, with paths relative to the app.

## Review Focus

1. **A smile that was hidden, then returned:** the match is listed even though `hiddenByRecipientAt` is set (Task 1).
2. **Logging out while the inbox loads:** the late answer must not fill the store for the next user (Task 4).
3. **A smile that arrives while others are being reported as seen:** it stays unseen (Task 4).
4. **Reporting as seen fails:** the dot stays on, and the client does not retry in a loop (Task 4).
5. **Repeating a smile after a match:** it must not mark anything as seen again (Task 2).

## Files

| File                                                                   | Responsibility after this PR                |
| ---------------------------------------------------------------------- | ------------------------------------------- |
| `packages/shared/zod/interaction/interaction.dto.ts`                   | `InboxItem`, `LikeResult`                   |
| `packages/shared/zod/interaction/interactionContext.dto.ts`            | Conversation fields, `stage`, `isAnonymous` |
| `apps/backend/src/services/interaction.service.ts`                     | Inbox query, seen, hide, smile, pass        |
| `apps/backend/src/api/routes/interaction.route.ts`                     | The endpoints in the spec                   |
| `apps/frontend/src/features/interaction/stores/useInteractionStore.ts` | `items`, contexts, refetching               |
| `apps/frontend/src/features/messaging/components/Messaging.vue`        | Loads the inbox and reports what it shows   |
| `MatchesList.vue`, `ReceivedLikesTeaser.vue`                           | Render props, emit events                   |

---

### Task 1: Inbox endpoints

**Files:**

- Modify: `packages/shared/zod/interaction/interaction.dto.ts`, `packages/shared/zod/apiResponse.dto.ts`
- Modify: `apps/backend/src/services/interaction.service.ts`, `apps/backend/src/api/routes/interaction.route.ts`
- Create: `apps/backend/src/__tests__/services/interaction.inbox.spec.ts`
- Test: `apps/backend/src/__tests__/routes/interaction.route.spec.ts`

**Interfaces:**

- Produces:

```ts
export const InboxItemSchema = z.object({
  id: z.string().cuid(),
  kind: z.enum(['smile', 'match']),
  profile: ProfileSummarySchema.nullable(),
  isSeen: z.boolean(),
})
export type InboxItem = z.infer<typeof InboxItemSchema>
export type InboxResponse = ApiSuccess<{ items: InboxItem[] }>

// InteractionService
getInbox(profileId: string, includeSmiles: boolean): Promise<InboxItem[]>
markInboxSeen(profileId: string, ids: string[]): Promise<void>
hideInboxItem(profileId: string, id: string): Promise<boolean>
```

- [ ] **Step 1: Write the failing service tests** in `interaction.inbox.spec.ts`. Set up mocks as in `interaction.service.extended.spec.ts`. That file doesn't mock `profileMatch.service`, so the real `statusFlags` is used. Rows come from this helper:

```ts
const row = (
  id: string,
  o: { match?: boolean; anonymous?: boolean; day?: number; seen?: boolean } = {}
) => ({
  id,
  fromId: `p-${id}`,
  isAnonymous: o.anonymous ?? false,
  seenAt: o.seen ? new Date() : null,
  createdAt: new Date(2026, 0, o.day ?? 1),
  from: {
    id: `p-${id}`,
    publicName: id,
    profileImages: [],
    likesReceived: o.match ? [{ id: 'mine' }] : [],
  },
})

it('orders matches, named smiles, anonymous smiles, newest first within each', async () => {
  mockPrisma.likedProfile.findMany.mockResolvedValue([
    row('anon', { anonymous: true, day: 9 }),
    row('namedOld', { day: 2 }),
    row('namedNew', { day: 3 }),
    row('match', { match: true, day: 1 }),
  ])
  const items = await service.getInbox('me', true)
  expect(items.map((i) => i.id)).toEqual(['match', 'namedNew', 'namedOld', 'anon'])
  expect(items.map((i) => i.kind)).toEqual(['match', 'smile', 'smile', 'smile'])
})

it('gives an anonymous smile nothing that identifies the sender', async () => {
  mockPrisma.likedProfile.findMany.mockResolvedValue([row('a', { anonymous: true })])
  expect(await service.getInbox('me', true)).toEqual([
    { id: 'a', kind: 'smile', profile: null, isSeen: false },
  ])
})

it('names the other person in a match, even if their smile was anonymous', async () => {
  mockPrisma.likedProfile.findMany.mockResolvedValue([
    row('a', { anonymous: true, match: true, seen: true }),
  ])
  expect(await service.getInbox('me', true)).toMatchObject([
    { kind: 'match', profile: { id: 'p-a' }, isSeen: true },
  ])
})

const smiles = {
  toId: 'me',
  hiddenByRecipientAt: null,
  from: { likesReceived: { none: { fromId: 'me' } } },
}
// No hiddenByRecipientAt here: a hidden smile that was returned is a listed match.
const matches = { isNew: true, from: { likesReceived: { some: { fromId: 'me' } } } }

it.each([
  { includeSmiles: true, OR: [smiles, matches] },
  { includeSmiles: false, OR: [matches] },
])('with includeSmiles $includeSmiles, selects the right rows', async ({ includeSmiles, OR }) => {
  mockPrisma.likedProfile.findMany.mockResolvedValue([])
  await service.getInbox('me', includeSmiles)
  expect(mockPrisma.likedProfile.findMany.mock.calls[0][0].where).toEqual({
    toId: 'me',
    from: { ...statusFlags, ...blocklistWhereClause('me') },
    OR,
  })
})
```

Also move the `markReceivedLikesSeen` and `hideReceivedLike` tests here under the new method names. Their expected queries stay the same: both are limited to `toId: 'me'`, and seen also to `seenAt: null`.

- [ ] **Step 2: Run them.** `pnpm --filter backend exec vitest run src/__tests__/services/interaction.inbox.spec.ts`. Expected: FAIL, `service.getInbox is not a function`.

- [ ] **Step 3: Add the DTO and the three service methods.** `getInbox` makes one `findMany`. It includes `from` with `profileImageInclude({ includeRestricted: true })` and `likesReceived: { where: { fromId: profileId }, select: { id: true } }`. A row is a match when that array isn't empty. Reuse `receivedLikesWhere` for the smile branch, and `pairEligibility` with `withVisibleImages` for photos. Sort in memory. Rename `markReceivedLikesSeen` and `hideReceivedLike` to the new names and update their two old routes, which stay until Task 5.

- [ ] **Step 4: Write the failing route tests.** Add the new methods to `mockService`, and rename the two existing ones.

```ts
it.each([true, false])('GET /inbox passes on whether dating is on (%s)', async (isDatingActive) => {
  mockService.getInbox.mockResolvedValue([])
  const session = { profileId: 'p1', profile: { isDatingActive } }
  await fastify.routes['GET /inbox'](makeReq({ session }), reply as any)
  expect(mockService.getInbox).toHaveBeenCalledWith('p1', isDatingActive)
  expect(reply.payload).toEqual({ success: true, items: [] })
})
```

For `POST /inbox/seen` with body `{ ids: [LIKE_ID] }`, expect `markInboxSeen('p1', [LIKE_ID])` and 200. For `PATCH /inbox/:id/hide`, expect 200 when the service returns `true` and 404 when it returns `false`. Each of the three returns 500 when the service throws.

- [ ] **Step 5: Add the three routes** with the limits from Global Constraints. `includeSmiles` is `req.session.profile.isDatingActive`, which is updated when dating is switched.

- [ ] **Step 6: Run** both backend spec files, `interaction.service.spec.ts` and `interaction.service.extended.spec.ts`. Expected: PASS.

- [ ] **Step 7: Commit** `feat(backend): serve smiles and matches as one inbox`

---

### Task 2: Returning a smile

**Files:**

- Modify: `apps/backend/src/services/interaction.service.ts` (`like`)
- Test: `apps/backend/src/__tests__/services/interaction.service.spec.ts`

**Interfaces:**

- Consumes: `markMatchAsSeen(a, b)`, which clears `isNew` on both smiles; `MessageService.acceptConversationOnMatch(a, b): Promise<Conversation | null>`, which returns null when there is no conversation or it was discarded.
- Produces: `like()` keeps its signature. `isMatch` is now read inside the transaction.

- [ ] **Step 1: Write the failing tests.** Extend `mockLikeTransaction(existing, returned = null)`: `tx.likedProfile.findUnique` answers by its `where` (`p1→p2` gives `existing`, `p2→p1` gives `returned`), and `tx.likedProfile.updateMany` is a mock.

```ts
const theirs = { fromId: 'p2', toId: 'p1' }

it('marks the returned smile as seen, since the viewer gets the match pop-up', async () => {
  const tx = mockLikeTransaction(null, theirs)
  expect((await service.like('p1', 'p2')).isMatch).toBe(true)
  expect(tx.likedProfile.updateMany).toHaveBeenCalledExactlyOnceWith({
    where: { fromId: 'p2', toId: 'p1', seenAt: null },
    data: { seenAt: expect.any(Date) },
  })
})

it.each([
  ['a first smile', null, null],
  ['a smile repeated after the match', { fromId: 'p1', toId: 'p2' }, theirs],
])('marks nothing as seen for %s', async (_case, existing, returned) => {
  const tx = mockLikeTransaction(existing, returned)
  await service.like('p1', 'p2')
  expect(tx.likedProfile.updateMany).not.toHaveBeenCalled()
})

it.each([
  { conversation: { id: 'c1' }, unlisted: true },
  { conversation: null, unlisted: false },
])('takes the match off the inbox only if the two already talk ($unlisted)', async (c) => {
  mockLikeTransaction(null, theirs)
  mockMessageService.acceptConversationOnMatch.mockResolvedValue(c.conversation)
  const unlist = vi.spyOn(service, 'markMatchAsSeen').mockResolvedValue(undefined)
  await service.like('p1', 'p2')
  expect(unlist).toHaveBeenCalledTimes(c.unlisted ? 1 : 0)
})
```

- [ ] **Step 2: Run** the file. Expected: the new tests FAIL.

- [ ] **Step 3: Change `like`.** Read the opposite smile after `lockMatchQueue`, inside the transaction, and remove the later read. When the smile is new and a match, run the `updateMany` above. After the transaction, if `acceptConversationOnMatch` returns a conversation, call `markMatchAsSeen(fromId, toId)`. Move the older match tests to `mockLikeTransaction`, because they mock the removed read. Add `updateMany` to the transaction mock in `interaction.service.restricted.spec.ts` if it needs it.

- [ ] **Step 4: Run** all `src/__tests__/services/interaction*` files. Expected: PASS.

- [ ] **Step 5: Commit** `fix(backend): don't notify people about a match they just made`

---

### Task 3: One dating `stage`

**Files:**

- Modify: `packages/shared/zod/interaction/interactionContext.dto.ts`, `packages/shared/zod/profile/profile.db.ts` (drop `hiddenBy`)
- Modify: `apps/backend/src/api/mappers/interaction.mappers.ts`, `apps/backend/src/db/includes/profileIncludes.ts` (drop `hiddenBy`)
- Modify in `apps/frontend/src/features/`: `interaction/components/InteractionButtons.vue`, `interaction/components/ConfirmPassDialog.vue`, `messaging/components/ConversationStarter.vue`, `messaging/components/ConversationDetail.vue`
- Test: `interaction.mappers.spec.ts`, `InteractionButtons.spec.ts`, `ConversationStarter.spec.ts`, `ConversationDetail.spec.ts`, `useConversationDetailViewModel.spec.ts`

**Interfaces:**

- Produces:

```ts
export const DatingStageSchema = z.enum(['none', 'smiled', 'smiledAtMe', 'match'])
export type DatingStage = z.infer<typeof DatingStageSchema>
// DatingContextSchema, replacing the seven flags:
//   stage: DatingStageSchema.nullable().default(null)   null = not eligible for dating
//   isAnonymous: z.boolean().default(true)              the viewer's own smile, unchanged
```

- [ ] **Step 1: Write the failing mapper tests,** replacing those for the removed flags.

```ts
const mine = [{ fromId: 'me', isAnonymous: true }]
const theirs = (isAnonymous: boolean) => [{ toId: 'me', isAnonymous }]

it.each([
  { name: 'no smiles', likesReceived: [], likesSent: [], stage: 'none' },
  { name: 'my smile', likesReceived: mine, likesSent: [], stage: 'smiled' },
  { name: 'their named smile', likesReceived: [], likesSent: theirs(false), stage: 'smiledAtMe' },
  { name: 'their anonymous smile', likesReceived: [], likesSent: theirs(true), stage: 'none' },
  { name: 'both smiles', likesReceived: mine, likesSent: theirs(true), stage: 'match' },
])('$name gives stage $stage', ({ likesReceived, likesSent, stage }) => {
  const profile = makeProfile({ likesReceived, likesSent } as any)
  expect(mapInteractionContext(profile, true, VIEWER_ID).stage).toBe(stage)
  expect(mapInteractionContext(profile, false, VIEWER_ID).stage).toBeNull()
})

// The viewer must not learn that an anonymous smile is waiting for an answer.
it('answers an anonymous smile exactly like no smile', () => {
  const context = (likesSent: unknown[]) =>
    mapInteractionContext(makeProfile({ likesSent } as any), true, VIEWER_ID)
  expect(context(theirs(true))).toEqual(context([]))
})
```

- [ ] **Step 2: Run** the mapper spec. Expected: FAIL, `stage` is undefined.

- [ ] **Step 3: Change the schema and the mapper,** and remove `hiddenBy` from the include, the profile type and the test helper. Expected: the mapper spec passes.

- [ ] **Step 4: Update the component tests.** In `InteractionButtons.spec.ts`, `baseContext` uses `stage: 'none'` instead of the seven flags, and the existing cases use the matching stage. Replace the `canLike: false` case with this:

```ts
it.each([
  { stage: null, toggle: false, likeBack: false, pass: false },
  { stage: 'none', toggle: true, likeBack: false, pass: false },
  { stage: 'smiled', toggle: true, likeBack: false, pass: true },
  { stage: 'smiledAtMe', toggle: false, likeBack: true, pass: false },
  { stage: 'match', toggle: false, likeBack: false, pass: false },
] as const)('offers the right buttons at stage $stage', ({ stage, toggle, likeBack, pass }) => {
  const wrapper = mount(InteractionButtons, mountOpts({ ...baseContext, stage }))
  expect(wrapper.find('.anonymous-toggle-stub').exists()).toBe(toggle)
  expect(wrapper.text().includes('interactions.like_them_back')).toBe(likeBack)
  expect(wrapper.find('[title="interactions.pass_button_title"]').exists()).toBe(pass)
  expect(wrapper.find('.btn-info').exists()).toBe(true)
})
```

In the messaging specs, `isMatch: true` becomes `stage: 'match'`, `likedByMe` becomes `'smiled'`, `likedMeRevealed` becomes `'smiledAtMe'`, and `canDate: true` becomes `stage: 'none'`.

- [ ] **Step 5: Change the components.**

| Old condition                              | New condition                                    |
| ------------------------------------------ | ------------------------------------------------ |
| `canDate && !isMatch && likedByMe`         | `stage === 'smiled'`                             |
| `canDate && !isMatch && likedMeRevealed`   | `stage === 'smiledAtMe'`                         |
| `canDate && !isMatch` (last branch)        | `stage === 'none'`                               |
| `isMatch`                                  | `stage === 'match'`                              |
| `partnerContext.canDate` for the highlight | `partnerContext` exists and its `stage !== null` |

Remove the click guards that repeat the branch a button is in, and the pass button's `disabled`. The anonymity toggle still ignores a click on the current value.

- [ ] **Step 6: Run** the listed frontend specs and `pnpm type-check`. Expected: PASS, and `grep -rnE "likedByMe|likedMeRevealed|passedByMe|canDate|canLike|canPass" apps/*/src packages/shared/zod` finds nothing.

- [ ] **Step 7: Commit** `refactor: describe a pair's dating state with one stage`

---

### Task 4: Frontend uses the inbox

**Files** (in `apps/frontend/src/features/`):

- Modify: `interaction/stores/useInteractionStore.ts`, `interaction/composables/useInteractionsViewModel.ts`
- Modify: `interaction/components/MatchesList.vue`, `ReceivedLikesTeaser.vue`, `ProfileInteractions.vue`
- Modify: `messaging/components/Messaging.vue`, `messaging/composables/useMessagingViewModel.ts`
- Modify: `app/composables/useNotificationState.ts`, `browse/views/BrowseProfiles.vue`
- Test: the spec file of each

**Interfaces:**

- Consumes: Task 1's endpoints, `InboxItem`, `InboxItemSchema`.
- Produces:

```ts
// useInteractionStore: state is { items: InboxItem[], contextByProfileId, initialized }
fetchInbox(): Promise<StoreResponse<void>>
markInboxSeen(): Promise<StoreResponse<void>>
hideInboxItem(id: string): Promise<StoreResponse<void>>
// sendLike, updateLike, passProfile, fetchContext, initialize, teardown keep their signatures

// useInteractionsViewModel
{ items, smiles, matches, like, updateLike, pass, contextFor, fetchContext,
  fetchInbox, markInboxSeen, hideInboxItem, isInitialized }

// MatchesList:         props { items: InboxItem[] }  emits select:profile(profileId)
// ReceivedLikesTeaser: props { items: InboxItem[] }  emits select:profile(profileId), hide(id)
```

- [ ] **Step 1: Rewrite the store spec.** Keep the bus and API mocks. Use `item(id, { kind = 'smile', isSeen = false })` and `inbox(...items)`, which returns `{ data: { success: true, items } }`. Tests:

| Test                                     | Assertion                                                                      |
| ---------------------------------------- | ------------------------------------------------------------------------------ |
| `sendLike` without a match               | `GET /interactions/inbox` is not called; the context is fetched                |
| `sendLike` with a match                  | `items` equals the server's answer                                             |
| `sendLike` with a match, refetch fails   | still returns `success: true` with the pair                                    |
| `passProfile`, `updateLike`              | the inbox is not fetched; the context is                                       |
| `hideInboxItem`                          | `PATCH /interactions/inbox/<id>/hide`, then `items` equals the server's answer |
| `hideInboxItem` refused                  | `items` unchanged, no fetch                                                    |
| two quick hides, older answer last       | `items` equals the newer answer (port the existing test)                       |
| `ws:new_match` handler                   | fetches at once                                                                |
| `ws:new_like`, `ws:update_like` handlers | one fetch 2000 ms after the last event (fake timers)                           |

```ts
it('reports only unseen items it lists, so one that arrives meanwhile stays unseen', async () => {
  mockApi.post.mockResolvedValue({ data: { success: true } })
  mockApi.get.mockResolvedValue(
    inbox(item(C), item(B, { isSeen: true }), item(A, { isSeen: true }))
  )
  const store = useInteractionStore()
  store.items = [item(B), item(A, { isSeen: true })]
  await store.markInboxSeen()
  expect(mockApi.post).toHaveBeenCalledExactlyOnceWith('/interactions/inbox/seen', { ids: [B] })
  expect(store.items.map((i) => i.isSeen)).toEqual([false, true, true])
})

it('keeps items unseen and does not refetch when reporting fails', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {})
  mockApi.post.mockRejectedValue(new Error('offline'))
  const store = useInteractionStore()
  store.items = [item(A)]
  expect((await store.markInboxSeen()).success).toBe(false)
  expect(store.items[0]!.isSeen).toBe(false)
  expect(mockApi.get).not.toHaveBeenCalled()
})

it('ignores an answer that arrives after logout', async () => {
  let answer!: (v: unknown) => void
  mockApi.get.mockReturnValueOnce(new Promise((r) => (answer = r)))
  const store = useInteractionStore()
  const loading = store.fetchInbox()
  store.teardown()
  answer(inbox(item(A)))
  await loading
  expect(store.items).toEqual([])
  expect(store.initialized).toBe(false)
})
```

- [ ] **Step 2: Run** the store spec. Expected: FAIL.

- [ ] **Step 3: Rewrite the store and view model.** No action edits `items`. Keep `fetchSeq`, and increase it in `teardown`. `markInboxSeen` returns success without a request when nothing is unseen. Remove `sent`, `passed`, `matches`, `receivedLikes`, `newMatchesCount`, `loading`, `error`, `removeLike`, `unpassProfile` and both old "seen" actions.

- [ ] **Step 4: Write the failing component tests.**
  - **`MatchesList.spec.ts`:** renders the given items; a click emits `select:profile` with the profile id. Remove the "seen" tests.
  - **`ReceivedLikesTeaser.spec.ts`:** keep the tests for named cards, the single anonymous card and the hide button, now driven by props and emitted events. Remove the refresh and "seen" tests.
  - **`useNotificationState.spec.ts`:** `hasMatchNotifications` is true when any item, smile or match, is unseen, and false for seen items or none.
  - **`useMessagingViewModel.spec.ts`:** `showEmptyState` is true only without conversations and without items.
  - **`BrowseProfiles.spec.ts`:** `fetchInbox` is not called when the profile first loads, and is called once for each later switch of dating.
  - **`Messaging.spec.ts`:** replace the dating tests with these. `vm` gains `items`, `smiles`, `matches` refs and `fetchInbox`, `markInboxSeen` mocks. `setVisibility` comes from the old teaser spec.

```ts
it('loads the inbox when opened and on return to the tab', async () => {
  mountMessaging()
  await flushPromises()
  expect(vm.fetchInbox).toHaveBeenCalledTimes(1)
  setVisibility('hidden')
  await nextTick()
  setVisibility('visible')
  await nextTick()
  expect(vm.fetchInbox).toHaveBeenCalledTimes(2)
})

it('reports shown items as seen, again after each change of the list', async () => {
  vm.items.value = [smile('l1')]
  mountMessaging()
  expect(vm.markInboxSeen).toHaveBeenCalledTimes(1)
  vm.items.value = [smile('l2'), smile('l1')]
  await nextTick()
  expect(vm.markInboxSeen).toHaveBeenCalledTimes(2)
})

it('in a hidden tab, reports only on return to it', async () => {
  setVisibility('hidden')
  vm.items.value = [smile('l1')]
  mountMessaging()
  expect(vm.markInboxSeen).not.toHaveBeenCalled()
  setVisibility('visible')
  await nextTick()
  expect(vm.markInboxSeen).toHaveBeenCalledTimes(1)
})

it('shows the teaser whenever the server lists a smile', () => {
  vm.smiles.value = [smile('l1')]
  expect(mountMessaging().find('.likes-teaser').exists()).toBe(true)
})
```

- [ ] **Step 5: Run** them. Expected: FAIL.

- [ ] **Step 6: Change the components.**
  - **`Messaging.vue`:** calls `fetchInbox` on mount and when the tab becomes visible. An immediate watcher on `[items, visibility]` calls `markInboxSeen` while the tab is visible and there are items. The dating check goes, since the server leaves smiles out.
  - **`useMessagingViewModel`:** passes through `items`, `smiles`, `matches`, `fetchInbox`, `markInboxSeen` and `hideInboxItem`.
  - **`ProfileInteractions.vue`:** drops the refresh on mount.
  - **`BrowseProfiles.vue`:** the existing `isDatingActive` watcher also calls the interaction store's `fetchInbox` when the previous value was not `undefined`.
  - **`useNotificationState`:** `items.some((i) => !i.isSeen)`.

- [ ] **Step 7: Run** the changed specs, then `pnpm --filter frontend test` and `pnpm type-check`. Expected: PASS.

- [ ] **Step 8: Commit** `refactor(frontend): show the inbox as the server lists it`

---

### Task 5: Smaller responses, old endpoints removed

**Files:**

- Modify: `packages/shared/zod/interaction/interaction.dto.ts`, `packages/shared/zod/apiResponse.dto.ts`, `packages/shared/zod/dto/websocket.dto.ts`
- Modify: `apps/backend/src/services/interaction.service.ts`, `apps/backend/src/api/routes/interaction.route.ts`
- Modify in `apps/frontend/src/`: `types/wsBusEvents.ts`, `features/app/components/AppNotifier.vue`, `features/app/components/MatchReceivedToast.vue`, `features/interaction/stores/useInteractionStore.ts`, `features/interaction/components/MatchPopup.vue`, `features/interaction/components/ProfileInteractions.vue`, `features/matchqueue/stores/matchQueueStore.ts`, `features/matchqueue/components/MatchQueuePanel.vue`
- Test: their spec files

**Interfaces:**

- Produces:

```ts
export const LikeResultSchema = z.object({
  isMatch: z.boolean(),
  from: ProfileSummarySchema, // the viewer
  to: ProfileSummarySchema, // the person they smiled at
})
export type LikeResult = z.infer<typeof LikeResultSchema>
export type LikeResponse = ApiSuccess<LikeResult> // fields at the top level, as in the spec

// InteractionService
like(fromId: string, toId: string, isAnonymous?: boolean): Promise<(LikeResult & { isNewLike: boolean }) | null>
updateLike(fromId: string, toId: string, data: { isAnonymous: boolean }): Promise<void>

// ws:new_match payload: { profile: ProfileSummary }
// store: sendLike(...): Promise<StoreResponse<LikeResult>>, updateLike(...): Promise<StoreResponse<void>>
```

- [ ] **Step 1: Update the backend tests.** `POST /like` returns exactly `{ success: true, isMatch, from, to }`, without `isNewLike`. `PATCH /like` returns exactly `{ success: true }` and still broadcasts `ws:update_like` without a payload. `ws:new_match` carries exactly `{ profile: from }`. The restricted-photo tests read `pair.to.profileImages` and `pair.from.profileImages`; port the list test there to `getInbox`. Add:

```ts
it.each([
  'GET /',
  'GET /received',
  'GET /sent',
  'GET /matches',
  'POST /received/seen',
  'POST /matches/seen',
  'PATCH /received/:likeId/hide',
])('%s no longer exists', (route) => {
  expect(fastify.routes[route]).toBeUndefined()
})
```

- [ ] **Step 2: Run** the backend interaction specs. Expected: FAIL.

- [ ] **Step 3: Change the backend.** Remove the seven routes; the service methods `getLikesReceived`, `getLikesReceivedCount`, `getLikesSent`, `getMatches`, `getNewMatchesCount`, `markMatchesSeen`, `unlike`, `unpass` and `getHiddenProfileIds`; the helper `toLikeEdge`; and their tests. Keep `receivedLikesWhere`, which the smile digest uses, and `markMatchAsSeen`.

- [ ] **Step 4: Update the frontend tests,** then the code. Mocks return the new shapes. `MatchPopup` takes `match: LikeResult` and passes `match.from` and `match.to` to `MatchPair`. The toast takes `profile` instead of `edge`.

- [ ] **Step 5: Remove the old shared types:** `InteractionEdge`, `InteractionEdgePair`, `ReceivedLike`, `InteractionStats`, their schemas, and `InteractionEdgesResponse`, `ReceivedLikesResponse`, `InteractionEdgeResponse`, `InteractionEdgeCountResponse`, `InteractionStatsResponse`.

- [ ] **Step 6: Run** `pnpm type-check && pnpm lint && pnpm test`. Expected: PASS, and `grep -rnE "InteractionEdge|ReceivedLike\b|InteractionStats|newMatchesCount" apps/*/src packages/shared/zod` finds nothing.

- [ ] **Step 7: Commit** `refactor: remove the old interaction lists`

---

### Task 6: Verify and open the PR

**Files:**

- Create: `.changeset/calm-inbox-gathers.md`
- Modify: `docs/ARCHITECTURE.md` (section "Dating interactions")

- [ ] **Step 1: Add the changeset,** `patch` for `@opencupid/backend`, `@opencupid/frontend` and `@opencupid/shared`:

> The inbox no longer lists smiles and matches from blocked or deactivated people, and the notification dot stays off for a match you just made and for smiles received while dating is off

- [ ] **Step 2: Document the inbox** below the table in `docs/ARCHITECTURE.md`: every item is a smile addressed to the viewer, a match is a returned one, and the server decides what is listed. Link the spec.

- [ ] **Step 3: Check in the running app** with the `chrome-devtools` MCP server and two eligible dev accounts, A and B. If the backend answers 404 for `/interactions/inbox`, its watcher is stale: touch `apps/backend/src/api.ts`.

| Action                                    | Expected                                                                     |
| ----------------------------------------- | ---------------------------------------------------------------------------- |
| A smiles anonymously at B                 | B's dot lights; the inbox shows only the anonymous card; then the dot clears |
| B opens A's profile                       | the ordinary smile button, no hint of A's smile                              |
| B smiles at A                             | B gets the match pop-up and no dot; A gets the toast and a dot               |
| A opens the inbox                         | the match is listed; the dot clears                                          |
| A writes to B                             | the match leaves both inboxes                                                |
| C, who already talks to B, matches with B | the toast shows; no match is listed                                          |
| D smiles at B, then B turns dating off    | the smile and the dot disappear; both return when dating is on again         |

- [ ] **Step 4: Run** `pnpm run ci:test`. Expected: PASS. The Playwright suite resets its database, so ask the user before running it.

- [ ] **Step 5: Commit** `docs: describe the interaction inbox`, push, and open the PR with `gh pr create`. The description covers the behaviour changes and what tabs opened before the deploy will do, as listed in the spec under "Release".

- [ ] **Step 6: Watch CI** in the background with `gh run watch --exit-status`. Fix failures until it is green.
