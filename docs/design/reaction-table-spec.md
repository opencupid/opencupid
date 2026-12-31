# One `Reaction` table for smiles, passes and matches

Status: draft, 2026-12-31. Follows [the interaction inbox](interaction-inbox-spec.md),
whose API stays the same.

## Problem

- A smile is a row in `LikedProfile`, a pass a row in `HiddenProfile`. Only code
  stops a pair from having both in one direction.
- A match isn't stored. Each reader looks for two opposite smiles.
- `isNew` means "nobody has written yet", `hiddenByRecipientAt` "dismissed". Both
  answer the same question: is this off the inbox list?
- A pass deletes the smile, and with it the record that it was emailed. Sent again,
  the smile is emailed again. A Redis key does the same job for live notifications.

## Design

One row per direction, kept when someone changes their mind. See `Reaction` in
`schema.prisma` for the columns.

| Before                             | After                                 |
| ---------------------------------- | ------------------------------------- |
| Row in `LikedProfile`              | `kind = SMILE`                        |
| Row in `HiddenProfile`             | `kind = PASS`                         |
| Pass deleted because a smile came  | `kind = NONE`                         |
| Two opposite smiles                | `matchedAt` is set, on both rows      |
| `isNew`, `hiddenByRecipientAt`     | `closedAt`                            |
| Redis key `smile-notified:from:to` | `notifiedAt`                          |
| `createdAt`                        | `reactedAt`, when `kind` last changed |

The inbox is every row addressed to me with `kind = SMILE` and no `closedAt`, minus
the people and settings the inbox spec leaves out.

`setReaction()` in `reaction.service.ts` is the only writer of `kind` and
`matchedAt`. It runs under the match queue lock and updates both rows of a pair.

| Event                          | My row                             | Their smile                 |
| ------------------------------ | ---------------------------------- | --------------------------- |
| I smile, no smile from them    | `SMILE`, unseen, open              |                             |
| I return their smile           | `SMILE`, unseen, open, `matchedAt` | `matchedAt`, open           |
| I repeat my smile              | only `isAnonymous` changes         |                             |
| I pass, no match               | `PASS`                             | unchanged                   |
| I pass, ending a match         | `PASS`, `matchedAt` cleared        | `matchedAt` cleared, closed |
| One of us writes after a match | closed                             | closed                      |

The row stays, but its `id` changes whenever it becomes a smile again. Otherwise
someone who once saw a named smile, or a match, would recognise the sender of a
later anonymous one by its id.

Dismissing a card closes only an unreturned smile. If it has become a match in the
meantime, the match stays listed.

An unreturned smile must stay unchanged when its recipient passes. If it vanished
from the list, the pass would tell who had sent an anonymous one.

## What changes for users

- A smile taken back and sent again is not emailed a second time. It is listed as
  new, as before.
- After a match ends, the person who ended it no longer finds the other one's smile
  in their inbox. It used to come back there as a received smile.

## Alternatives

- **One row per pair:** every query has to work out which side the viewer is on, as
  `Conversation` does.
- **Separate match and notification tables:** more rows to keep in agreement, for
  no reader that needs them.

## Release

There is a short outage, because no smile may be saved between the copy and the
start of the new backend. **The usual order, start first and migrate afterwards,
doesn't work for this release.** On the host, with the release tag checked out, the
versions in `.env` updated and the new images pulled:

```bash
docker compose -f docker-compose.production.yml stop backend worker
docker compose -f docker-compose.production.yml run --rm backend npx prisma migrate deploy
docker compose -f docker-compose.production.yml exec -T db \
  sh -c 'psql -U "$POSTGRES_USER" "$POSTGRES_DB"' \
  < apps/backend/prisma/data-migrations/20270101120000_reaction.sql
docker compose -f docker-compose.production.yml up -d --no-deps frontend admin backend worker
```

Start the apps only once the copy has printed its counts. If they were started
before it, inboxes and matches look empty, and the copy refuses to run as soon as
someone has reacted. Stop `backend` and `worker` again then, and back up `Reaction`.
The rows in it are the reactions made since; everything older is still in the old
tables. Decide by hand how to combine the two before starting again.

The copy also closes matches between people who already talk, so
`20261231120000_liked_profile_is_new_with_conversation.sql` can be skipped if both
changes are released together.

The old tables stay for one release, unused, so the previous version can be started
again. It would not know about reactions made since.

### Dropping the old tables

Migration `20270102120000_drop_liked_and_hidden_profile` must go out in a later
release than the copy, once the copied data has been checked. After it, the version
from before `Reaction` can't be started again.

It stops without changing anything if a smile or pass in the old tables has no row in
`Reaction`: the copy was skipped, or the previous version was started again and saved
more. Copy the missing rows, then let Prisma retry:

```bash
npx prisma migrate resolve --rolled-back 20270102120000_drop_liked_and_hidden_profile
npx prisma migrate deploy
```
