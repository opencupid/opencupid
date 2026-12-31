# One interaction inbox: simpler API and store for smiles and matches

Status: draft, 2026-12-31

## Problem

The inbox shows received smiles and matches, but the API makes the client work
out what belongs there:

- `GET /interactions` returns `sent`, `matches`, `receivedLikes` and
  `newMatchesCount`. `useInteractionStore` moves people between these lists after
  each action, then refetches because only the server knows the count.
- Smiles and matches each have their own "seen" endpoint, store action and
  component watcher.
- No component uses `sent` or `passed`, yet every refresh loads all sent smiles
  with their photos. `removeLike` and `unpassProfile` call routes that don't exist.
- Smiles from blocked or deactivated people stay in the inbox. The daily smile
  email already leaves them out.
- With dating off, the inbox hides received smiles, but unseen ones still light
  the notification dot, and nothing on screen can clear it.

## Goals

1. The server decides what is in the inbox. The client displays it.
2. One list, one "seen" flow, one rule for the notification dot.
3. The profile buttons read one `stage` instead of combining booleans.

**Not in this PR:** any database change. The move to a single `Reaction` table is
a separate PR behind the same API.

**Must not happen:** an anonymous sender becomes identifiable, through a profile,
a `stage`, an id or a WebSocket payload.

## Approaches

| Approach                                        | Trade-off                                                                                   |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **API and store first, schema second** (chosen) | Most of the frontend benefit at low risk. The inbox query stays awkward until the second PR |
| Both at once                                    | No interim query, but one large PR that mixes a data migration with a UI change             |
| Schema only                                     | Fixes the split match status, but the frontend stays as complex as it is                    |

## API

### `GET /interactions/inbox`

```ts
type InboxItem = {
  id: string // LikedProfile id of the smile the viewer received
  kind: 'smile' | 'match'
  profile: ProfileSummary | null // null only for an anonymous smile
  isSeen: boolean
}
```

Every item is a smile addressed to the viewer:

- **`smile`**: the viewer has not smiled back and has not hidden it.
- **`match`**: the viewer has smiled back and nobody has written yet (`isNew`).
  Always has a profile, even if the smile was anonymous.

Left out in both cases: senders who are blocked in either direction, blocked by
an admin, or inactive (`blocklistWhereClause` and `statusFlags`, as in the email
digest). Smiles are also left out while the viewer's dating is off,
as stored in the database: the session can be out of date after a switch on another
device.

One exception: an anonymous smile stays when either of the two blocks the other.
If it vanished, the block would tell who had sent it.

Order: matches, named smiles, anonymous smiles; newest first within each.
Photos keep following the pair's eligibility (`withVisibleImages`).

### Other endpoints

| Endpoint                                              | Change                                                                  |
| ----------------------------------------------------- | ----------------------------------------------------------------------- |
| `POST /interactions/inbox/seen` `{ ids }`             | New. Sets `seenAt` where it is null, only on smiles the viewer received |
| `PATCH /interactions/inbox/:id/hide`                  | Replaces `/received/:likeId/hide`, same behaviour                       |
| `POST /interactions/like/:targetId`                   | Returns `{ isMatch, matchId, from, to }`; both people as summaries      |
| `PATCH /interactions/like/:targetId`                  | Returns only `success`                                                  |
| `GET /interactions/context/:targetId`                 | Returns `stage`, see below                                              |
| `GET /interactions`, `/received`, `/sent`, `/matches` | Removed                                                                 |
| `POST /interactions/received/seen`, `/matches/seen`   | Removed                                                                 |

The `ws:new_match` payload shrinks to `{ profile }`. `ws:new_like` and
`ws:update_like` keep having no payload.

### `stage`

Replaces `likedByMe`, `likedMeRevealed`, `isMatch`, `passedByMe`, `canLike`,
`canPass` and `canDate`. The first matching row wins:

| `stage`      | Meaning                                               |
| ------------ | ----------------------------------------------------- |
| `null`       | The pair isn't eligible for dating: no dating buttons |
| `match`      | Both have smiled                                      |
| `smiled`     | Only the viewer has smiled                            |
| `smiledAtMe` | They sent the viewer a **named** smile                |
| `none`       | Anything else, including an anonymous smile from them |

`isAnonymous` stays and describes the viewer's own smile. A pass has no stage,
because no button depends on it. The conversation fields are unchanged.

## Changes when a smile is returned

`InteractionService.like` detects the match inside its transaction, under the
existing lock. For a new match:

1. The smile the viewer just returned stays as it is. The client reports the match
   as seen when it shows the pop-up, so a match whose pop-up never appeared still
   lights the dot. It uses the `matchId` from the answer (null without a match),
   because its own list may not have the match yet.
2. If the two already have a conversation that isn't discarded, `isNew` is
   cleared on both smiles. The match toast and email still go out, but the match
   isn't listed.

## Frontend

**Store.** `useInteractionStore` keeps `items` and `contextByProfileId`. Actions
refetch `items`. Hiding and marking as seen also apply the change locally once the
server confirms it, so it shows even if the refetch fails. The guard that drops
out-of-order responses stays. A fetch the server refuses is tried again after a
minute. `ws:new_match` also refreshes that person's context, if it is loaded.

| Refetch the inbox                           | Don't refetch           |
| ------------------------------------------- | ----------------------- |
| Smile that makes a match                    | Smile without a match   |
| Marked as seen, or hidden                   | Pass without a smile    |
| `ws:new_match` (at once)                    | Change of own anonymity |
| `ws:new_like`, `ws:update_like` (debounced) |                         |
| Inbox opened, or its tab visible again      |                         |
| Viewer turns dating on or off               |                         |
| Viewer blocks someone                       |                         |
| Message to or from a listed match           |                         |
| Pass that takes back the viewer's smile     |                         |
| WebSocket (re)connected                     |                         |

The right-hand actions don't change the viewer's inbox. Refetching after each one
would also exceed the endpoint's limit of 25 requests a minute, since the match
queue allows 60 smiles or passes.

**Inbox.** `Messaging.vue` owns loading and marking as seen: while the tab is
visible, it reports the ids of displayed items that aren't seen. `MatchesList` and
`ReceivedLikesTeaser` only render the items they are given. All anonymous smiles
still share one card and count as displayed with it.

**Notification dot.** `items.some((i) => !i.isSeen)`, or unread messages.

**Removed.** `sent`, `passed`, `matches`, `receivedLikes`, `newMatchesCount`,
`removeLike`, `unpassProfile`, both "seen" actions, and the backend's unused
`unlike`, `unpass`, `getHiddenProfileIds` and `getLikesReceivedCount`.

## Tests

- **Inbox query:** each kind; hidden, blocked, admin-blocked and inactive senders;
  dating off; match with and without a conversation; order.
- **Privacy:** an anonymous smile has no profile and gives `stage: 'none'`.
- **Seen and hide:** another person's smile id changes nothing.
- **Returning a smile:** the viewer's item is seen once the pop-up is shown.
- **Store:** each refetch trigger, and an out-of-order response is dropped.
- **Components:** each `stage` in `InteractionButtons`; seen is reported only while
  the tab is visible.

## Release

After the new backend is deployed, run
`apps/backend/prisma/data-migrations/20261231120000_liked_profile_is_new_with_conversation.sql`.
It clears `isNew` on old matches between people who already talk, which the inbox
would otherwise list as new.

Tabs opened before the deploy keep running the old code until they are reloaded:

- The inbox and its notification dot stop updating.
- The smile and pass buttons disappear from profiles, because the old code reads
  the removed flags as "not eligible".
- A smile sent from the match queue is saved, but the old code can't read the
  answer. It shows an error and puts the card back.

The match toast keeps working, because it reads only `profile` from the payload.
The update banner, which checks for a new version every 5 minutes, asks the user
to reload. No compatibility routes are added.

Changeset: `patch` for backend, frontend and shared.

## Left to the second PR

A smile withdrawn and sent again can still be emailed twice, because a pass deletes
the row that records the email. [The `Reaction` table](reaction-table-spec.md) keeps it.
