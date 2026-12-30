# User content moderation

Status: approved, 2026-12-30

## Problem

An admin can block a whole account but not a single bad post, event or
community. The only per-item switch, `UserContent.isVisible`, belongs to the
author, so an admin who used it could be overruled by the author.

## Goals

1. An admin can block and unblock any `UserContent` item from the admin GUI.
   Blocking requires a written reason.
2. The author sees the date and the reason on the item in My posts.
3. The author cannot reinstate, edit or delete a blocked item, through the GUI
   or the API.
4. Nobody else sees a blocked item anywhere.
5. The moderation data is not tied to `UserContent`. Adding another type, such
   as `Image`, takes one column and a changed constraint.

## Non-goals

- Moderating anything other than `UserContent`.
- Emailing or pushing a notification to the author.
- Letting members report content, or authors appeal.
- Changing the profile trust flags or their admin list.

## Approaches

| Approach                                                                                                                           | Trade-off                                                                                                                                                                                           |
| ---------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A. `ModerationFlag` table with one nullable foreign key per type, plus an `isModerated` column on the moderated table (chosen)** | Real foreign keys with cascade, keeps history, and public queries read one column with no join. The block state is stored twice, so both must be written together. Each new type needs a migration. |
| A without the column                                                                                                               | Nothing stored twice, but every public query has to check the flag table.                                                                                                                           |
| B. `targetType` + `targetId`                                                                                                       | A new type needs no migration, but there are no foreign keys, rows can be orphaned, and Prisma can't filter content by it.                                                                          |
| C. Only columns on each moderated table                                                                                            | Simplest reads, but the reason and date are repeated on every table and there is no history.                                                                                                        |

## Data model

`ModerationFlag`:

| Column                   | Type                             | Notes                                    |
| ------------------------ | -------------------------------- | ---------------------------------------- |
| `id`                     | cuid                             |                                          |
| `userContentId`          | nullable FK, `ON DELETE CASCADE` | the only target for now                  |
| `reason`                 | string                           | shown to the author verbatim             |
| `flaggedAt`              | datetime, default now            |                                          |
| `flaggedBy`              | string                           | `admin:manual`, as in `ProfileTrustFlag` |
| `clearedAt`, `clearedBy` | nullable                         | set on unblock                           |

Two rules live in the migration SQL because Prisma's schema can't express them:

- a CHECK that exactly one target column is set;
- a partial unique index allowing one active flag (`clearedAt IS NULL`) per item.

`UserContent` gains `isModerated Boolean @default(false)`. It is true exactly
while the item has an active flag:

- `ModerationFlag` holds the reason, dates and history. `isModerated` answers "may
  this be shown or changed?".
- Only `ModerationService` writes either one, and it writes both in the same
  transaction, so they can't disagree.
- Public queries filter on `isModerated` and never read `ModerationFlag`. Only the
  My posts list and the admin list read it, to show the reason.

**Adding `Image` later:** in `ModerationFlag`, add a nullable `imageId` with its
foreign key, add it to the CHECK, and add its partial unique index. Add
`isModerated` to `Image`, and teach `ModerationService` the new target. That type
still needs its own read filters, admin list and author notice.

## Behaviour

**Everyone but the author.** A blocked item is treated like a hidden one. It is
missing from the feed, map, browse grid, nearby lists, search and profile
content lists. Its direct link, calendar file and RSVP return 404. Blocking and
unblocking clear the map cache, which otherwise keeps results for 30 minutes.

**Author.** The item stays in My posts and its direct link works for them. Every
owner DTO carries `isModerated`. The items returned by `GET /content/me`, which
fills My posts, also carry `moderation: { reason, flaggedAt }` when blocked.
Public DTOs carry neither, and no DTO for members carries `flaggedBy`. Under a
blocked item:

- EN: `Blocked by a moderator on {date}. Reason: {reason}`
- HU: `Moderátor letiltotta: {date}. Indoklás: {reason}`

Edit, delete and visibility are disabled. The server enforces this too:

- Editing, deleting or changing visibility returns the 404 already used for
  "not found or access denied".
- Attaching, detaching, reordering, deleting or captioning the item's photos
  returns 403. The check locks the item's row in the same transaction as the
  change, so it can't slip past a block made at that moment.

If the app was already open when the block happened, the notice appears the next
time the author opens My posts, or as soon as a change they try is refused. An
edit form closes when its save is refused with 404. Until then the server still
refuses changes.

**Unblocking** clears the flag and `isModerated`. It never touches `isVisible`, so
an item its author had hidden stays hidden. Blocking it again creates a new
flag, and the author sees only the active one.

**Admin.** The Moderation page gets two tabs:

- **Profile:** the existing trust flag list, unchanged.
- **User content:** a grid of items, newest first, filtered by kind and status
  (all, active, blocked). It includes items hidden by their author and leaves
  out deleted ones. Each card shows the first image, kind, text, author, date,
  a "Hidden by author" badge where it applies, and any active block. Text
  includes an event's venue and a community's description, contact URL and email;
  addresses are plain text, not links. The list pages by a `(createdAt, id)`
  cursor, so content added or deleted meanwhile doesn't repeat or skip items.

Block opens a dialog with a required reason of 1–1000 characters after
trimming, and warns that the author will see it exactly as written. Unblock
asks for confirmation. If two admins act at once, the second gets a 409 and the
first reason is kept.

## Known limits

- Deleting the account still deletes blocked items and their flags.
- The importer's admin endpoint (`DELETE /admin/events/:id`) can still remove a
  blocked event and release its external reference. A later re-import would
  then create a new, unblocked event.
- Blocking hides the item, not its image files. Image URLs are unsigned and
  don't expire, so anyone who saved a direct URL can still open the photo.

## Rollout

This release needs a different order from the usual frontend-first deploy:

1. **Migrate before the new backend starts,** because its content queries need
   the new column. The running container doesn't have the new migration, so run it
   from the new image. It only adds a table and a column with a default,
   so the old version keeps working.

   ```bash
   docker compose -f docker-compose.production.yml run --rm --no-deps backend npx prisma migrate deploy
   ```

2. **Deploy the backend and worker.** The old frontend ignores the new field.
3. **Deploy the frontend and admin.** The new frontend requires `isModerated`, so
   My posts would fail to load against an old backend.
