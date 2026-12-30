# User Content Moderation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins can block and unblock a post, event or community with a reason that its author sees and cannot override.

**Architecture:** A generic `ModerationFlag` table (one nullable foreign key per moderated type) holds the reason and history. `UserContent.isModerated` mirrors whether a flag is active, and `ModerationService` writes both in one transaction. Shared Prisma `where` fragments filter on `isModerated` in every read and owner write, so public queries never touch the flag table.

**Tech Stack:** Prisma/Postgres, Fastify, Zod, Vue 3, Bootstrap 5 (bootstrap-vue-next in the frontend, plain classes in admin), Vitest.

**Spec:** [user-content-moderation-spec.md](user-content-moderation-spec.md)

## Global Constraints

- Work on branch `feat/moderate-user-content`. Never commit to `main`.
- Migrations contain schema only, no data changes.
- Reason: 1–1000 characters after trimming. `flaggedBy` / `clearedBy` value: `admin:manual`.
- EN copy: `Blocked by a moderator on {date}. Reason: {reason}`
- HU copy: `Moderátor letiltotta: {date}. Indoklás: {reason}`
- No fallback values or compatibility shims.
- Run `pnpm exec prettier --write` on changed files only, before each commit.
- `docs/design/combined-digest-spec.md` is someone's untracked file. Never stage it; add files by path.

## Review Focus

1. **The author's page was open when the block happened.** A PATCH with `isVisible: true` must be refused. (Task 3)
2. **The author had already hidden the item.** Unblocking must not publish it. (Task 1)
3. **Two admins block at once, or one double-clicks.** The second gets a 409 and the first reason survives. (Tasks 1, 5)
4. **An item is blocked, unblocked, then blocked again.** The author sees only the current reason. (Task 4)
5. **The reason contains HTML or line breaks.** It shows as plain text with line breaks kept. (Task 7)

---

### Task 1: ModerationFlag table, isModerated column and service

**Files:**

- Modify: `apps/backend/prisma/schema.prisma`, `apps/backend/src/test-utils/prisma.ts`
- Create: `apps/backend/prisma/migrations/<timestamp>_moderation_flag/migration.sql`, `apps/backend/src/services/moderation.service.ts`
- Regenerate: `packages/shared/zod/generated/`
- Test: `apps/backend/src/__tests__/services/moderation.service.spec.ts`

**Interfaces — Produces:**

```ts
/** What a flag points at. Add `| { imageId: string }` when images become moderatable. */
export type ModerationTarget = { userContentId: string }

class ModerationService {
  // singleton via getInstance()
  flag(
    target: ModerationTarget,
    reason: string,
    flaggedBy: string
  ): Promise<'flagged' | 'already_flagged'>
  clear(target: ModerationTarget, clearedBy: string): Promise<'cleared' | 'not_flagged'>
}
```

- [ ] **Step 1: Add the model,** and these two fields on `UserContent`:

```prisma
/// True exactly while a ModerationFlag is active. Written only by moderation.service.ts.
isModerated       Boolean          @default(false)
moderationFlags ModerationFlag[]
```

```prisma
/// Admin block on one piece of content; active while clearedAt is null.
/// Exactly one target column is set (CHECK constraint in the migration), and a
/// target has at most one active flag (partial unique index in the migration).
/// To moderate another model, add its nullable FK here and to both of those,
/// and an isModerated column on that model.
model ModerationFlag {
  id            String       @id @default(cuid())
  userContentId String?
  userContent   UserContent? @relation(fields: [userContentId], references: [id], onDelete: Cascade)
  /// Shown to the author verbatim.
  reason        String
  flaggedAt     DateTime     @default(now())
  flaggedBy     String
  clearedAt     DateTime?
  clearedBy     String?

  @@index([userContentId, clearedAt])
}
```

- [ ] **Step 2: Create the migration**

Run: `pnpm --filter backend exec prisma migrate dev --create-only --name moderation_flag`

If Prisma offers to reset the database, decline and generate the SQL with `prisma migrate diff` instead. The generated SQL must only add `UserContent.isModerated` and create this table, its index and its foreign key; delete any unrelated statement. Then append:

```sql
-- Not expressible in Prisma schema. Add each new target column to this list.
ALTER TABLE "ModerationFlag" ADD CONSTRAINT "ModerationFlag_one_target_check"
  CHECK (num_nonnulls("userContentId") = 1);

CREATE UNIQUE INDEX "ModerationFlag_active_userContent_key"
  ON "ModerationFlag"("userContentId") WHERE "clearedAt" IS NULL;
```

- [ ] **Step 3: Apply and regenerate**

Run: `pnpm --filter backend exec prisma migrate deploy && pnpm --filter backend prisma:generate`
Expected: one migration applied; `ModerationFlagSchema.ts` appears in the generated Zod folder.

- [ ] **Step 4: Verify the constraints on the dev database**

In one transaction that ends in `ROLLBACK`, insert flags for an existing `UserContent` id. Use a savepoint before each insert that should fail. Expected: a null target fails the CHECK; a second active flag fails the unique index; a second flag succeeds once the first has `clearedAt`.

- [ ] **Step 5: Write the failing tests.** Add `moderationFlag: { create, findFirst, findMany, updateMany }` to `createMockPrisma`.

```ts
const target = { userContentId: 'c1' }

it('flag stores the reason and marks the content blocked in one transaction', async () => {
  expect(await service.flag(target, 'spam', 'admin:manual')).toBe('flagged')
  expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1)
  expect(mockPrisma.moderationFlag.create).toHaveBeenCalledWith({
    data: { userContentId: 'c1', reason: 'spam', flaggedBy: 'admin:manual' },
  })
  expect(mockPrisma.userContent.update).toHaveBeenCalledWith({
    where: { id: 'c1' },
    data: { isModerated: true },
  })
})
it('flag reports already_flagged and writes nothing else', async () => {
  mockPrisma.moderationFlag.create.mockRejectedValue(
    new Prisma.PrismaClientKnownRequestError('dup', { code: 'P2002', clientVersion: 'x' })
  )
  expect(await service.flag(target, 'other', 'admin:manual')).toBe('already_flagged')
  expect(mockPrisma.userContent.update).not.toHaveBeenCalled()
})
it('flag rethrows other database errors', async () => {
  mockPrisma.moderationFlag.create.mockRejectedValue(new Error('down'))
  await expect(service.flag(target, 'spam', 'admin:manual')).rejects.toThrow('down')
})
it('clear closes the active flag and unblocks, leaving isVisible alone', async () => {
  mockPrisma.moderationFlag.updateMany.mockResolvedValue({ count: 1 })
  expect(await service.clear(target, 'admin:manual')).toBe('cleared')
  expect(mockPrisma.$transaction).toHaveBeenCalledTimes(1)
  expect(mockPrisma.moderationFlag.updateMany).toHaveBeenCalledWith({
    where: { userContentId: 'c1', clearedAt: null },
    data: { clearedAt: expect.any(Date), clearedBy: 'admin:manual' },
  })
  expect(mockPrisma.userContent.update).toHaveBeenCalledWith({
    where: { id: 'c1' },
    data: { isModerated: false },
  })
})
it('clear reports not_flagged when nothing is active', async () => {
  mockPrisma.moderationFlag.updateMany.mockResolvedValue({ count: 0 })
  expect(await service.clear(target, 'admin:manual')).toBe('not_flagged')
  expect(mockPrisma.userContent.update).not.toHaveBeenCalled()
})
```

- [ ] **Step 6: Run and see them fail**

Run: `pnpm --filter backend exec vitest run src/__tests__/services/moderation.service.spec.ts`
Expected: FAIL, module not found.

- [ ] **Step 7: Implement `ModerationService`.** In both methods write the flag first, then `isModerated`, inside one `prisma.$transaction`. Rely on the unique index (P2002) for `already_flagged` instead of checking first, and catch it outside the transaction, because Postgres aborts a transaction after a failed insert.
- [ ] **Step 8: Run again.** Expected: PASS.
- [ ] **Step 9: Commit** `feat(backend): add generic moderation flags`

---

### Task 2: Hide blocked content from everyone but its author

**Files:**

- Create: `apps/backend/src/db/includes/userContentWhere.ts`
- Modify: `userContent.service.ts`, `post.service.ts`, `event.service.ts`, `community.service.ts`, `search.service.ts` (all in `apps/backend/src/services/`)
- Test: `apps/backend/src/db/includes/__tests__/userContentWhere.spec.ts`, plus the existing specs of those services

**Interfaces — Produces:**

```ts
/** What anyone may see. */
export const publicContentWhere = { isDeleted: false, isVisible: true, isModerated: false }
/** What one viewer may open: anything public, plus their own hidden or blocked items. */
export const viewableContentWhere = (viewerProfileId: string) => ({
  isDeleted: false,
  OR: [{ postedById: viewerProfileId }, publicContentWhere],
})
/** What its author may still change. */
export const editableContentWhere = (profileId: string) => ({
  postedById: profileId,
  isDeleted: false,
  isModerated: false,
})
```

Each uses `satisfies Prisma.UserContentWhereInput`.

- [ ] **Step 1: Write the failing tests**
  - `userContentWhere.spec.ts`: one `toEqual` per fragment with the values above.
  - For each of `findFeed`, `findInBounds`, `findNearby`, `findByProfileId`, `findAllWithLocation`: `expect(where).toMatchObject({ isDeleted: false, isVisible: true, isModerated: false })`, and the call's `include` has no `moderationFlags`
  - `findByProfileIdOwner`: `expect(where.isModerated).toBeUndefined()`
  - For `findByIdMetadata`, and `findByIdHydrated` and `findManyByIdsHydrated` of each kind: `expect(where).toMatchObject(viewableContentWhere('viewer-1'))`
  - For `findByProfileIdHydrated` of each kind: filtered when `includeInvisible` is false, not filtered when true.
  - `rsvp`: its lookup uses `viewableContentWhere(profileId)`, and it throws `EventNotVisibleError` when nothing is found.
  - Search: for each kind, the raw SQL text contains `p."isModerated" = false`.
- [ ] **Step 2: Run and see them fail**

Run: `pnpm --filter backend exec vitest run src/db src/__tests__/services`
Expected: the new assertions FAIL.

- [ ] **Step 3: Replace the inline conditions with the fragments**

| Inline condition today                                                                          | Replace with                                                             |
| ----------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `isDeleted: false, isVisible: true`                                                             | `...publicContentWhere`                                                  |
| `isDeleted: false, OR: [{ postedById }, { isVisible: true }]`, including `assertEventVisibleTo` | `...viewableContentWhere(viewerProfileId)`                               |
| `isVisible: opts.includeInvisible ? undefined : true` (with its `isDeleted`)                    | `...(opts.includeInvisible ? { isDeleted: false } : publicContentWhere)` |

`findInBounds` and `findAllWithLocation` also spread `notPastEventWhere()`, which has its own `OR`. That is safe with `publicContentWhere`, but never combine it with `viewableContentWhere`.

In `searchUserContent`, add `AND p."isModerated" = false`.

- [ ] **Step 4: Check nothing was missed**

Run: `grep -rn "isVisible: true" apps/backend/src --include=*.ts | grep -v __tests__`
Expected: only `userContentWhere.ts`.

- [ ] **Step 5: Run the tests from Step 2.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(backend): hide blocked content from other members`

---

### Task 3: Refuse the author's changes to blocked content

**Files:**

- Modify: `apps/backend/src/services/userContent.service.ts`, `apps/backend/src/services/image.service.ts`, `apps/backend/src/api/routes/image.route.ts`, `apps/backend/src/api/routes/content/image.route.ts`
- Test: the existing specs of those four files, and `post.service.spec.ts`

**Interfaces:**

- Consumes: `editableContentWhere(profileId)` (Task 2)
- Produces: new `ImageServiceErrorCode` value `'CONTENT_BLOCKED'`

- [ ] **Step 1: Write the failing tests**
  - `softDelete`, `setVisibility` and `updateBaseScalars` (through `PostService.update`): the `updateMany` `where` matches `editableContentWhere('p1')`.
  - `PostService.update('c1', 'p1', { isVisible: true })` with `updateMany` returning `{ count: 0 }`: returns `null`, and neither `postContent.update` nor `userContent.update` is called.
  - `attachToUserContent`, `detachFromUserContent`, `reorderUserContentGallery`, `deleteImage`, `updateImage`: when the blocked-content lookup finds a row, each rejects with `{ code: 'CONTENT_BLOCKED' }`, writes nothing and unlinks no file.
  - `deleteImage` on an image that isn't in blocked content still deletes it.
  - Routes: `CONTENT_BLOCKED` returns 403 from content image attach, detach and reorder, and from `DELETE /image/:id` and `PATCH /image/:id`.
- [ ] **Step 2: Run and see them fail**

Run: `pnpm --filter backend exec vitest run src/__tests__/services src/__tests__/routes`

- [ ] **Step 3: Use `editableContentWhere`** in the three `updateMany` calls, keeping `id` and `kind`.
- [ ] **Step 4: Guard the image methods.** Add to `ImageService` and call it before each method's transaction, after any ownership check:

```ts
/** `where` picks the content: { id } or { images: { some: { imageId } } }. */
private async assertContentNotBlocked(where: Prisma.UserContentWhereInput): Promise<void>
```

It looks for a `userContent` row matching `where` with `isModerated: true`, and throws `ImageServiceError('CONTENT_BLOCKED', 'Content is blocked')` if there is one.

- [ ] **Step 5: Map the code to 403** in the five route handlers: `sendError(reply, 403, 'CONTENT_BLOCKED')`.
- [ ] **Step 6: Run the tests from Step 2.** Expected: PASS.
- [ ] **Step 7: Commit** `feat(backend): refuse author changes to blocked content`

---

### Task 4: Give the author the block date and reason

**Files:**

- Create: `packages/shared/zod/moderation/moderation.dto.ts`
- Modify: `packages/shared/zod/userContent/userContent.dto.ts`, `apps/backend/src/services/userContent.service.ts`, and `post.mappers.ts`, `event.mappers.ts`, `community.mappers.ts`, `userContent.mappers.ts` in `apps/backend/src/api/mappers/`
- Test: `apps/backend/src/__tests__/api/{post,event,community,userContent}.mappers.spec.ts`, `userContent.service.spec.ts`

**Interfaces — Produces:**

```ts
// moderation.dto.ts
export const ModerationNoticeSchema = z.object({ reason: z.string(), flaggedAt: z.coerce.date() })
export type ModerationNotice = z.infer<typeof ModerationNoticeSchema>

// OwnerUserContentOverlaySchema gains:
isModerated: z.boolean(),
/** Only GET /content/me loads it, and only blocked items have it. */
moderation: ModerationNoticeSchema.optional(),

// userContent.service.ts
export const activeModerationInclude = {
  moderationFlags: { where: { clearedAt: null }, select: { reason: true, flaggedAt: true } },
} as const satisfies Prisma.UserContentInclude
/** hydratedContentInclude plus activeModerationInclude; used only by findByProfileIdOwner. */
export type OwnerContentRow // payload type of that include
```

- [ ] **Step 1: Write the failing tests**
  - For each kind, the owner mapper returns the row's `isModerated`.
  - For each kind, `mapOwnerUserContent` returns `moderation: { reason: 'spam', flaggedAt }` for a row with one active flag, and no `moderation` key for `moderationFlags: []`.
  - For each kind, the public and detail mappers' output has no `isModerated`, `moderation` or `moderationFlags` key, even for a blocked row.
  - `findByProfileIdOwner` is called with an `include.moderationFlags` whose `where` is `{ clearedAt: null }`, so a cleared reason is never loaded. `findByProfileId` is called without `include.moderationFlags`.
- [ ] **Step 2: Run and see them fail**

Run: `pnpm --filter backend exec vitest run src/__tests__/api src/__tests__/services/userContent.service.spec.ts`

- [ ] **Step 3: Implement.** Set `isModerated: row.isModerated` in the three per-kind owner mappers. Change `mapOwnerUserContent` to take an `OwnerContentRow` and add `moderation` from `row.moderationFlags[0]` to the per-kind result. Don't add `activeModerationInclude` to any include that public reads share.
- [ ] **Step 4: Run the tests, then `pnpm type-check`.** Expected: PASS. Add `isModerated: false` to typed owner fixtures, and to raw owner fixtures the frontend store parses, wherever a check fails.
- [ ] **Step 5: Commit** `feat: include the block reason in the author's own content list`

---

### Task 5: Admin API

**Files:**

- Create: `packages/shared/zod/admin/content.dto.ts`, `apps/backend/src/api/routes/admin/content.route.ts`
- Modify: `apps/backend/src/services/userContent.service.ts`, `apps/backend/src/api/routes/admin.route.ts` (register with prefix `/content`)
- Test: `apps/backend/src/__tests__/routes/admin/content.route.spec.ts`, `userContent.service.spec.ts`

**Interfaces:**

- Consumes: `ModerationService.flag` / `clear` (Task 1), `activeModerationInclude`, `ModerationNoticeSchema` (Task 4)
- Produces:

```ts
// content.dto.ts
export const AdminContentStatusSchema = z.enum(['all', 'active', 'blocked'])
export type AdminContentStatus = z.infer<typeof AdminContentStatusSchema>
export const AdminContentQuerySchema = z.object({
  kind: ContentKindSchema.optional(),
  status: AdminContentStatusSchema.default('all'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(24),
})
export type AdminContentQuery = z.infer<typeof AdminContentQuerySchema>
export const BlockContentPayloadSchema = z.object({ reason: z.string().trim().min(1).max(1000) })
export const AdminContentItemSchema = z.object({
  id: z.string(),
  kind: ContentKindSchema,
  content: z.string(),
  createdAt: z.coerce.date(),
  isVisible: z.boolean(),
  postedBy: z.object({ id: z.string(), publicName: z.string() }),
  images: z.array(PublicImageSchema),
  moderation: ModerationNoticeSchema.nullable(),
})
export type AdminContentItem = z.infer<typeof AdminContentItemSchema>

// UserContentService
listForModeration(q: AdminContentQuery): Promise<{ rows: ModerationContentRow[]; total: number }>
existsNotDeleted(id: string): Promise<boolean>
```

| Endpoint                                          | Success                                                         | Errors                                                          |
| ------------------------------------------------- | --------------------------------------------------------------- | --------------------------------------------------------------- |
| `GET /admin/content`                              | `{ success, items: AdminContentItem[], total, page, pageSize }` | 400 invalid query                                               |
| `POST /admin/content/:id/block` with `{ reason }` | `{ success }`                                                   | 400 invalid reason, 404 missing or deleted, 409 already blocked |
| `POST /admin/content/:id/unblock`                 | `{ success }`                                                   | 404 missing or deleted, 409 not blocked                         |

- [ ] **Step 1: Write the failing service tests.** `listForModeration`:
  - always sets `isDeleted: false` and never filters on `isVisible`;
  - `active` adds `isModerated: false`; `blocked` adds `isModerated: true`; `all` adds neither;
  - page 3 with pageSize 24 uses `skip: 48, take: 24` and `orderBy: [{ createdAt: 'desc' }, { id: 'asc' }]`;
  - `count` receives the same `where` as `findMany`.
- [ ] **Step 2: Write the failing route tests.** Follow the setup in `routes/admin/event.route.spec.ts`.
  - Block with `{ reason: '  spam  ' }` calls `flag({ userContentId: id }, 'spam', 'admin:manual')`, then `evictAll`, and returns 200.
  - Reasons `''`, `'   '`, 1001 characters, and a missing body each return 400 without calling `flag`.
  - `already_flagged` and `not_flagged` return 409 without calling `evictAll`.
  - Unknown or deleted id returns 404 for both actions.
  - Unblock calls `clear({ userContentId: id }, 'admin:manual')`, then `evictAll`.
  - `status=bogus` returns 400.
  - In `admin.route.spec.ts`: the content route is registered under `/content`, inside the plugin that has the admin-header hook.
- [ ] **Step 3: Run and see them fail**

Run: `pnpm --filter backend exec vitest run src/__tests__/routes src/__tests__/services/userContent.service.spec.ts`

- [ ] **Step 4: Implement** the DTO, service methods and route.
- [ ] **Step 5: Run again.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(backend): add admin endpoints to block user content`

---

### Task 6: Admin Moderation tabs

**Files:**

- Create: `apps/admin/src/components/ProfileTrustPanel.vue`, `apps/admin/src/components/UserContentModerationPanel.vue`, `apps/admin/src/composables/useContentModeration.ts`
- Modify: `apps/admin/src/pages/ModerationPage.vue`
- Test: specs for both panels in `apps/admin/src/components/__tests__/`, and `apps/admin/src/pages/__tests__/ModerationPage.spec.ts`

**Interfaces:**

- Consumes: Task 5's endpoints and types, imported from `@zod/admin/content.dto`
- Produces:

```ts
listContent(q: { kind?: ContentKind; status: AdminContentStatus; page: number; pageSize: number }): Promise<ListContentResponse>
blockContent(id: string, reason: string): Promise<{ success: true }>
unblockContent(id: string): Promise<{ success: true }>
```

- [ ] **Step 1: Move the current page** body and script into `ProfileTrustPanel.vue`, keeping its flag count but not the `Moderation` heading. Move its spec with it, changing only imports and names.

Run: `pnpm --filter admin exec vitest run`. Expected: PASS, showing the move changed nothing.

- [ ] **Step 2: Write the failing tests**
  - Page: shows tabs `Profile` and `User content`; Profile is active first; clicking the other swaps the panel. Use the `nav nav-tabs` markup from `ProfilesPage.vue`.
  - Panel, listing: renders text, author, kind and image for each item; an item without images renders no `<img>`; `isVisible: false` shows `Hidden by author`; a blocked item shows its date, reason and an `Unblock` button instead of `Block`; an empty list shows `No content`.
  - Panel, filters: changing kind or status refetches from page 1 with the new values.
  - Panel, block dialog: the confirm button is disabled for a blank reason and while saving; the dialog contains `The author will see this reason exactly as written.`; confirming calls `blockContent('c1', 'spam')` with the trimmed reason and refetches from page 1.
  - Panel, unblock: asks for confirmation, then calls `unblockContent('c1')` and refetches.
  - Panel, errors: a rejected call shows the error in the dialog, which stays open with the typed reason.
- [ ] **Step 3: Run and see them fail,** with the Step 1 command.
- [ ] **Step 4: Implement.** Use a responsive Bootstrap grid (`row row-cols-1 row-cols-md-2 row-cols-xl-3 g-3`), the infinite scroll and modal patterns from `ProfileTrustPanel.vue`, the `v-modal-focus` directive if its current uses fit, and `PublicProfileLink.vue` for the author. Clamp long text with CSS. Page size 24. Always refetch from page 1 after an action, because changing a filtered list shifts the offsets of later pages.
- [ ] **Step 5: Run again.** Expected: PASS.
- [ ] **Step 6: Commit** `feat(admin): moderate user content from the Moderation page`

---

### Task 7: Author's notice and disabled buttons

**Files:**

- Modify: `apps/frontend/src/features/posts/components/OwnerToolbar.vue`, `apps/frontend/src/features/userContent/components/MyContentList.vue`, `packages/shared/i18n/en.json`, `packages/shared/i18n/hu.json`
- Test: `OwnerToolbar.spec.ts`, new `apps/frontend/src/features/userContent/components/__tests__/MyContentList.spec.ts`

**Interfaces:**

- Consumes: `item.isModerated: boolean` and `item.moderation?: { reason: string; flaggedAt: Date }` (Task 4)
- Produces: `OwnerToolbar` prop `disabled: boolean` (required); i18n key `posts.messages.blocked` with `{date}` and `{reason}`

- [ ] **Step 1: Write the failing tests**
  - `OwnerToolbar` with `disabled: true`: all three buttons have the `disabled` attribute, and clicking them emits nothing. With `false`: none are disabled.
  - `MyContentList`, blocked item: toolbar gets `disabled: true`; the notice shows the date and reason; the card has `opacity-50`.
  - `MyContentList`, `isModerated: false`: no notice, and the toolbar is enabled.
  - Reason `'<b>x</b>\nline 2'`: the notice text contains `<b>x</b>`, and it has no `b` element.
- [ ] **Step 2: Run and see them fail**

Run: `pnpm --filter frontend exec vitest run src/features/posts src/features/userContent`

- [ ] **Step 3: Implement.** Put the notice after the toolbar in the DOM, because the toolbar is positioned over the bottom of the card. Use a small `alert alert-warning` with `white-space: pre-line`. Format the date with `Intl.DateTimeFormat(locale.value, { dateStyle: 'medium' })`, as `EventMapPopup.vue` does. Use the copy from Global Constraints. Never use `v-html`.
- [ ] **Step 4: Run again, then `pnpm test:i18n`.** Expected: PASS.
- [ ] **Step 5: Commit** `feat(frontend): show authors why their content is blocked`

---

### Task 8: Docs, real-app check and PR

**Files:**

- Modify: `docs/user-content-howto.md`
- Create: `.changeset/firm-gates-hold.md`

- [ ] **Step 1: Update the how-to.** A new content kind must use the `userContentWhere.ts` fragments, and set `isModerated` in its owner mapper.
- [ ] **Step 2: Add the changeset:** `minor` for `@opencupid/backend`, `@opencupid/frontend` and `@opencupid/admin`, with the text `Admins can block individual posts, events and communities with a reason, which the author sees in My posts`.
- [ ] **Step 3: Check in the running app** with the chrome-devtools MCP, using two dev accounts and the admin GUI:
  1. As the author, create an event and hide it. As admin, block it and then unblock it. It is still hidden.
  2. Show the event and check the second account sees it on the map. Block it. It disappears from that account's map, search and direct link.
  3. As the author, My posts shows the notice and three disabled buttons, in EN and in HU.
  4. From the author's session, send `PATCH /content/events/:id` with `{ "isVisible": true }`. Expected: 404.
  5. Unblock it. It is back on the second account's map.
  6. In the dev database, count `UserContent` rows where `isModerated` differs from "has a flag with `clearedAt IS NULL`". Expected: 0.
- [ ] **Step 4: Run the full checks**

Run: `pnpm test`, `pnpm lint`, `pnpm type-check`, then `pnpm run ci:test`
Expected: all pass.

- [ ] **Step 5: Commit, push and open the PR.** Its description must include the rollout note from the spec: run the migration before the new backend starts, and deploy the backend before the frontend. Watch CI in the background until it is green.
