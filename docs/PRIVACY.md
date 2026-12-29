# Privacy

## User activity segmentation

OpenCupid records lightweight session timestamps (start time only) when users interact with the platform. No behavioral content is stored — sessions contain no IP addresses, device information, request paths, or event payloads.

These timestamps are distilled daily into a per-user activity summary that classifies each user into one of four segments: new, returning, frequent, or dormant. The summary stores only aggregate counts (active days and session count over the last 28 days) alongside the computed segment.

Raw session data is automatically deleted after 28 days. Activity summaries are deleted immediately when a user deletes their account.

The segment also affects where a profile appears in the browse grid: more active profiles rank higher, alongside distance, dating compatibility and a random shuffle. The segment itself, last-active times and the ranking score are never shown to other users or sent to the browser. Only the order of the list reflects them, and only coarsely.

## Match queue

For people with dating on, OpenCupid keeps a queue of the profiles they could be shown to smile at or pass on. Each entry links one person to one candidate and records whether the two currently fit each other's preferences, and when the entry was created, first shown, included in an email, closed (after a smile, a pass or the first message) and reopened. It stores no distance, activity segment or ranking score, and other members cannot see it.

Entries stay when someone switches dating off, but they are no longer used until dating is on again. All entries that involve a person, in their own queue and in other people's, are deleted together with their account.

If you passed on someone and they later smile at you, they come back to your queue once. Because only a smile brings back a person you passed on, you can infer that they sent it, even when the smile is anonymous.
