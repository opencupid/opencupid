# Match queue: smile or pass, one profile at a time

Status: approved, 2026-12-29

Items marked **(builder call)** were filled in by the author, not decided by
the product owner. They can be changed without reopening the design.

## Intent

People with dating on get a queue of the people they are mutually eligible
with, nearest first. They see one profile at a time and smile or pass. The aim,
as the author reads it, is more smiles and matches: the dev database (a prod
snapshot) holds 113 smiles across about 160 dating profiles.

Queues are short. The first full sync on that database gave a median of 21
candidates per person and at most 51. Most
people finish in one sitting, so "all caught up" and the notice that someone
new has arrived are core parts of the feature.

## Goals

1. Everyone available is offered at once. There is no daily ration.
2. Someone acted on does not come back, except as described in "Pass".
3. Nearby people come first.
4. People hear about new candidates: a dot in the app and a grouped email.
5. A pass is never revealed to the person passed on.

## Non-goals

- Changing who is eligible, the map, or the browse grid's order. People who
  were passed stay on the map and grid.
- Messaging, undo, filters or a remaining-people count in the queue.
- Push notifications for new candidates.

## Anti-goals

- Showing a blocked person.
- Hinting that someone in the queue has smiled anonymously, through a label,
  the order, or any field in a response.

## Approaches considered

1. Work the queue out on request and store only who has been shown. Always
   correct, little to maintain. This was the author's recommendation.
2. **Store each person's queue (chosen by the product owner).** Scales to large
   queues, and "new" is simply an entry not yet shown. The cost is that every
   change affecting eligibility must update other people's queues; see
   "Keeping the queue right".
3. Work it out on request and count new sign-ups by join date. Least to build,
   but misses people who turn dating on later or change preferences.

## Behaviour

### Who is in the queue

A candidate is offered when all of these hold:

- Both sides have dating on and fit each other's age, gender and kids
  preferences, both accounts are active, onboarded and not admin-blocked, and
  neither has blocked the other.
- The candidate is not hidden from results (no face photo and no intro), as in
  browse. A hidden viewer still gets a queue. **(builder call)**
- The viewer has not smiled at or passed on them, on any screen.
- The two have no conversation, whoever started it and whatever its status.

**Which eligibility check.** The app has two that disagree about kids
preferences: `areMutuallyCompatible` (decides whether the profile page offers
the smile button) treats an empty `prefKids` as "no preference", while the
query in `findMutualMatchesFor` (the map halo) does not, and it ignores a
candidate's kids preference when the viewer's `hasKids` is unset. The queue
uses `areMutuallyCompatible`, so everyone offered can be smiled at. Bringing
the halo query in line is a separate fix. **(builder call)**

### Smile

- Swiping right, the smile button and the right arrow key all send an
  **anonymous** smile at once. There is no confirmation and no anonymity choice.
- If the other person had already smiled, the existing "It's a match!" pop-up
  appears. Otherwise the existing "You smiled at {name}" toast does.
- The profile page's smile button keeps its anonymous/named choice.
- The recipient is notified as for any smile today.

### Pass

- Swiping left, the pass button and the left arrow key pass at once.
- A pass records the viewer's decision. **It never deletes the other person's
  smile**, so the viewer's received-smile count does not move.
- Nothing is sent to the person passed on. Today `POST /interactions/pass`
  always broadcasts `ws:update_like` to the target; it must do so only when the
  viewer's own smile was removed.
- The passed person still has the viewer in their own queue.
- Smiling at a passed person elsewhere replaces the pass, as today.
- **Taking back a smile** (the existing pass button and confirmation on a
  profile you smiled at) deletes only your own smile and records a pass.

### Coming back after a pass

If Bob passed on Alice and Alice **then** sends Bob a smile, anonymous or not,
Alice returns to Bob's queue.

- This happens once per person. If Bob passes again it is final, whatever
  Alice sends, so nobody can return by taking back and resending.
- A smile sent before the pass does not bring her back, and neither does
  switching an earlier smile from anonymous to named. **(builder call)**
- She returns only while the pair is eligible and has no conversation.
- She counts as not yet shown, so the dot lights up again. She is not counted in
  the email, because the smile sends its own. **(builder call)**
- **Accepted trade-off:** because passed people return only after a smile, Bob
  can infer that an anonymous smile came from Alice. The product owner chose
  this knowingly, and chose to keep the first-visit message without a caveat.

### Named smiles

A candidate who sent the viewer a named smile has "They smiled at you" at the
top of the card. It does not change their position. **(builder call)**
Anonymous smiles show nothing.

### Order

```
score = 0.70 * proximity(distanceKm) + 0.30 * activity(segment)
```

`proximity`, the activity weights, and the handling of missing home locations
and missing summaries are reused from `browseRanking.service.ts`. A candidate
without a location gets a proximity of 0. **(builder call)** Highest
first, then profile id. There is no randomness. The weights are constants
**(builder call)**: distance counts most, and an active person 25 km away
(0.65) narrowly beats a dormant one 5 km away (0.61).

The order is computed when the queue is opened, never stored. No distance,
segment or score appears in a response.

## Screen

Route `/matches`, full screen over the browse area. **(builder call on path)**

```
+--------------------------------+
| <  Your matches                |
+--------------------------------+
| (:) They smiled at you         |  named smiles only
| +----------------------------+ |
| | == -- --                   | |  photo, 4:3
| |                            | |  tap left/right half
| +----------------------------+ |
| Eszter                         |
| Szeged, Hungary                |
| [permaculture] [folk dance]    |
| Social intro ...               |
| ------------------------------ |
| Dating intro ...               |  card scrolls
|        ( X )      ( :) )       |  fixed at the bottom
+--------------------------------+
```

- The card is today's full profile content (`ProfileContent`), scrolled
  vertically. A sideways drag moves the card, fades in a "Pass" or "Smile"
  stamp and commits past a threshold; otherwise the card springs back.
- Photos change by tapping, not swiping, because a sideways swipe means smile
  or pass. The full-screen photo view is not available here. **(builder call)**
- Pass and smile use the existing icons and are the only actions. There is no
  message button and no undo.
- Dragging uses `@vueuse/core`, already a dependency. Reduced-motion settings
  are respected.
- If a smile or pass fails to save, the card returns with the existing error
  toast. **(builder call)**
- **Viewer without a face photo:** the app's existing rule applies, so they see
  other people's photos blurred here too. **(builder call)**
- **First visit:** a panel with the anonymity message and "Got it", shown once
  per device. **(builder call on "per device")**
- **Empty:** "You're all caught up", with a button to the map.
- **Entry point:** a button beside inbox and profile on the browse screen, only
  with dating on. It has a dot while any offered candidate has not been shown.
  A received smile does not refresh the dot, because the timing would point at
  whoever sent it.
- Opening `/matches` with dating off goes to the dating settings.
  **(builder call)**

### Wording

The product owner approved these texts with this document.

| Where                                   | English                                                   | Hungarian                                                    |
| --------------------------------------- | --------------------------------------------------------- | ------------------------------------------------------------ |
| Title                                   | Your matches                                              | Hozzád illő emberek                                          |
| First visit, heading **(builder call)** | Smiles you send here are anonymous                        | Az innen küldött mosolyok névtelenek                         |
| First visit, message                    | They won't know who sent it until they smile back at you. | Csak akkor derül ki, hogy tőled jött, ha visszamosolyog rád. |
| First visit, button                     | Got it                                                    | Rendben                                                      |
| Empty, heading                          | You're all caught up                                      | Mindenkit megnéztél                                          |
| Empty, text                             | We'll let you know when there's someone new.              | Szólunk, ha lesz valaki új.                                  |
| Empty, button                           | Browse the map                                            | Irány a térkép                                               |
| Email subject                           | {count} new people match what you're looking for          | {count} új hozzád illő ember                                 |

The first-visit message is the existing `interactions.anonymous_like_explanation`
text, which stays unchanged on the profile page. "They smiled at you", "Pass",
the toast and the match pop-up reuse existing keys.

## Storage

One new table, `MatchQueueEntry`, one row per viewer and candidate:

| Field                     | Meaning                                                     |
| ------------------------- | ----------------------------------------------------------- |
| `viewerId`, `candidateId` | primary key; both cascade when a profile is deleted         |
| `isEligible`              | the pair currently passes the eligibility rules above       |
| `closedAt`                | the viewer smiled or passed, or the pair has a conversation |
| `reopenedAt`              | when a smile brought the candidate back; set at most once   |
| `addedAt`                 | when the entry was created                                  |
| `shownAt`                 | when the card was first displayed                           |
| `emailedAt`               | when the candidate was counted in an email                  |

A candidate is **offered** when `isEligible` and `closedAt` is null.

Smiles and passes stay in `LikedProfile` and `HiddenProfile`. An entry that
stops being eligible is switched off, not deleted, so turning dating off and on
does not make someone "new" again.

## Keeping the queue right

One operation, `syncProfile(profileId)`, works out everyone eligible with that
profile and updates the entries in both directions. It is idempotent.

| Event                                                                                                     | Effect                                                                                                                    | When                       |
| --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Dating or account status, preferences, birthday, gender, kids, hidden-from-results or admin block changes | `syncProfile`                                                                                                             | queued job, within seconds |
| Smile or pass                                                                                             | close the viewer's entry                                                                                                  | same transaction           |
| New smile at someone who had passed on the sender                                                         | if `reopenedAt` is empty and there is no conversation: remove that pass, set `reopenedAt`, clear `closedAt` and `shownAt` | same transaction           |
| First message in a new conversation                                                                       | close both entries                                                                                                        | same transaction           |
| Block                                                                                                     | set `isEligible` to false on both entries                                                                                 | same transaction           |
| Unblock                                                                                                   | `syncProfile`                                                                                                             | queued job                 |
| Every night, after the activity job                                                                       | `syncProfile` for every dating profile                                                                                    | scheduled job              |

The nightly run covers birthdays and repairs anything missed. **Its first run
is also the launch step:** it creates entries for every eligible pair and
closes those that already have a smile, pass or conversation. There is no data
in the Prisma migration.

## API

- `GET /match-queue`: the offered candidates in order, as public profiles, each
  with `smiledAtMe` (true only for a named smile). The pair is eligible, so
  restricted photos are visible under the existing rule. It returns
  the best 50.
- `GET /match-queue/status`: whether any offered candidate has not been shown.
- `POST /match-queue/:profileId/shown`: called when a card is displayed.
- Smile and pass use the existing endpoints. Their limit rises from 3 to 60 per
  minute; at 3, a fourth swipe within a minute fails.
- A smile is refused when either person has blocked the other or the pair is no
  longer eligible, with the same answer in every case.
- One person's smiles notify the same recipient at most once in 24 hours.
  Matches always notify.

## Email

Sent by its own daily job at 09:00 UTC, not by the nightly sync, so nobody is
emailed in the middle of the night **(builder call)**. It goes to a person with
dating on when:

- at least **3** offered candidates have never been shown, never been emailed
  and were not reopened by a smile, and
- at least **7 days** have passed since their last one (latest `emailedAt`).

It states the number and links to `/matches`. It names nobody. The counted
entries then get `emailedAt`, so ignoring the queue does not repeat the email.

- It uses the existing `reminders` email preference, which the schema already
  describes as covering "match reminders". Turning it off also turns off the
  nearby sign-ups digest, so the unsubscribe label must say so.
  **(builder call)**
- It goes on the bulk queue and signs the recipient in for 72 hours, like the
  nearby digest, because dormant users' sessions have expired.
  **(builder call)**
- The job supports a dry run and a list of chosen profiles, like the nearby
  digest, so it can be checked before it is scheduled. **(builder call)**
- At launch every queue is entirely new, so most dating users get this email
  in the first run. That is intended, as the launch announcement.

## Delivery

Separate pull requests, in this order:

1. **Privacy fix, shippable now.** `ws:new_like` and `ws:update_like` send the
   sender's profile to the recipient's browser even when the smile is
   anonymous. Anonymous smiles must carry no sender identity.
2. Pass no longer deletes the other person's smile or notifies them.
3. Table, sync and nightly sync job.
4. API, higher rate limits and the queue screen.
5. Entry button and dot. Nothing is reachable by users before this.
6. Email.

Each has tests beside the code it changes and a changeset. `docs/PRIVACY.md`
gains the queue's stored data and the return-after-pass inference.

### Tests that matter most

- A pass leaves the other person's smile and the received count unchanged and
  sends that person nothing.
- Pass, smile, return, pass again, new smile: the person stays gone.
- A smile sent before the pass does not cause a return.
- A block removes both entries before the request completes.
- No response or live update reveals an anonymous smiler.
- Turning dating off and on creates no new dot or email.
- `syncProfile` agrees with `areMutuallyCompatible` in both directions.
- The email needs 3 new people and 7 days, and never repeats the same people.

## Measuring it

Track smiles and passes with a "queue" source in the existing analytics. Watch
smiles and matches per week, how many people clear their queue, returns from
the email, and `reminders` opt-outs. Exclude the system profile.

## Left to the builder

Component structure, swipe threshold and animation, paging, job names, and the
email's body text, which the product owner approves before it is merged.
