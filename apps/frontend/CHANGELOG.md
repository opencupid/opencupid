# frontend

## 0.113.0

### Minor Changes

- 656ec7f: Closing the details of an item picked from the nearby strip or search brings the map back to the previous zoom level

### Patch Changes

- 899f76c: Pressing Escape now closes the open profile, inbox or detail panel, and no longer hides the nearby strip on the map
- e2d5718: The notification dot no longer stays on for matches and smiles that the inbox has already shown

## 0.112.0

### Minor Changes

- 5db5917: The send button in conversations is a split button: its menu holds the send mode setting, and its icon shows the chosen mode
- 5db5917: Show every named smile in the messages drawer, and a single card for anonymous smiles that opens the match queue

  Links that lead out of the inbox and profile drawers no longer end up on the map, and the match queue buttons have tooltips

### Patch Changes

- da9f110: Anonymous smiles no longer keep the notification dot on after they have been seen in the messages drawer

## 0.111.0

### Minor Changes

- 13c534a: Confirm account deletion through an emailed link instead of typing the email address
- b9558a5: Admins can block individual posts, events and communities with a reason, which the author sees in My posts
- 49de07a: Email about new smiles once a day, with the number of new smiles not yet seen in the inbox, instead of one email per smile. The email links to the inbox, or to the match queue when all the smiles are anonymous

### Patch Changes

- 18500e3: Stop sending the `interaction-message` Umami event when the message button on a profile is clicked; message sends are already tracked by the `*-message-sent` events

## 0.110.0

### Minor Changes

- 75c4b12: The map layers and create menu popovers have a close button.
- 75c4b12: The profile, inbox, matches and create buttons show a tooltip with their label on hover.

### Patch Changes

- 75c4b12: The anonymous smile hint now opens the match queue instead of the map. The match queue intro lies over the queue and shows the card deck icon.

## 0.109.0

### Minor Changes

- 7803c64: Add a button beside inbox and profile on the browse screen that opens the match queue, for people with dating on. It has a dot while someone in the queue has not been shown yet.
- 0404392: Rework the match queue screen: the next person's card shows behind the current one, a close button replaces the back arrow, and smiling no longer shows a toast. In Hungarian the screen is now called "Fészer".
- 2baefe4: Add the match queue at /matches for people with dating on: everyone they could match with, one at a time and nearest first, to smile at or pass on by swiping, with buttons or with the arrow keys. Smiles sent there are anonymous. Nothing links to it yet. Up to 60 smiles and 60 passes a minute are allowed, instead of 3.

  A smile is now refused when either person has blocked the other, when an admin has blocked them, or when they don't fit each other's dating preferences. Repeated smiles from the same person notify the recipient at most once in 24 hours; matches always do. Escape no longer closes the match pop-up, including on the profile page.

- e40c99f: Make the buttons on the browse map stand out from the map markers: the profile, inbox, matches and create buttons form a solid panel at the screen edge, and the map layers button has moved next to the zoom buttons, where a second tap on it closes the layers again. The create button now opens a "Post something" popover with labelled advert, event and community tiles, on the map and in My posts.
- 5443b5d: Show a card deck icon on the match queue button instead of the smile

### Patch Changes

- 85d77cb: Make the settings panel scroll on small screens, so the language selector and the delete account button are no longer cut off, and shorten the Hungarian dating mode label so it no longer wraps in the profile panel
- 4607dd2: Use Nunito for headings, so the Hungarian ő and ű are easy to tell from ö and ü

## 0.108.1

### Patch Changes

- db6db4b: Hide the dating mode help button while dating mode is off.

## 0.108.0

### Minor Changes

- 043d6e8: Add a help button next to the dating mode toggle that explains matches and smiles

### Patch Changes

- 0b8e206: Close the event editor's date picker as soon as a day is selected

## 0.107.1

## 0.107.0

### Minor Changes

- 8a73e25: Let users hide likes from their received likes list

## 0.106.0

## 0.105.1

### Patch Changes

- 127a8a4: Image upload: shorter dating-only checkbox label with a "What is this?" hover popover; hidden while dating mode is off
- 4246826: Keep the onboarding no-face photo warning and its buttons visible on small screens, and shorten its Hungarian wording

## 0.105.0

### Minor Changes

- e961961: Pulse the map marker when selecting a nearby item and lower the search focus zoom from 12 to 10

### Patch Changes

- f1f3cc9: Use a white pulse ring on map markers in dark mode for better contrast
- fe708ac: ci: split e2e into its own workflow
- a983495: Fix community and event card titles rendering dark and blurred over pictures in dark mode

## 0.104.0

### Minor Changes

- f9767bb: Map tile URLs accept a `{lang}` token, replaced with the UI language so map labels follow it

## 0.103.2

### Patch Changes

- dacd297: Remove unused frontend and root dependencies (#1696)
- 90c3ce3: Update Vue, zod, i18next backends and other runtime dependencies within their current majors to fix security advisories (#1696)
- fc7a659: Declare shared dependency versions once in a pnpm catalog (#1696)
- fa237ba: Remove the "Help wanted translating" link from the language selector
- f9744e8: e2e stack seeds its own welcome-message sender instead of inheriting the dev ADMIN_PROFILE_ID, and the onboarding spec checks the welcome arrives (#1779)
- 87cdfe5: Update markdown-it, axios and dompurify to fix security advisories (#1696)
- 9bac59d: Update Vite, Vitest and build tooling within their current majors to fix security advisories (#1696)

## 0.103.1

### Patch Changes

- 35ba8e8: Map markers get an accessible name (the person's name or the post, event or community text); e2e specs for onboarding, map and grid (#1779)
- 5a7508b: Logging out now revokes the session on the server (#1781)
- 097023d: Magic-link page: say plainly when a login link was already used, label the error button "Request new link", and drop the redundant top-left back chevron
- 3564818: Unmount the app shell when the session ends, so the browse map stops fetching after logout (#1785)
- e1d9ae4: Rebuild the frontend e2e suite foundation: production-build test stack, seeded personas, auth specs and a CI smoke job; low-complexity captcha challenges in NODE_ENV=test (#1779)
- 3564818: Drop a pending map viewport fetch when the browse map unmounts (#1785)

## 0.103.0

### Minor Changes

- f8ac183: Browse grid "new since" filter: the nearby digest link opens the grid on only the people who joined since the recipient's last visit or digest, with a "Show everyone" button. The grid no longer shows its result count line.
- ef15dac: Track text, image and voice message sends and voice message playbacks in Umami

### Patch Changes

- 2a6fb4f: Allow blob: in script-src so the voice recorder's AudioWorklet loads in Firefox; recording no longer hangs on Send (#1761)
- bb8112b: Nearby digest links open the browse grid on the recipient's 25 km area, and go only to profiles with the social side on. A signed-in user opening a login link is sent to its redirect instead of plain Browse, keeping the email's UTM tags.

## 0.102.0

### Minor Changes

- 1466ce4: Voice messages: recording bar with discard, countdown and a dedicated Send button; image button hidden while recording; beep every second in the last 5 seconds; translated recorder error messages

### Patch Changes

- a69eba2: Remove the email placeholder from the account deletion confirmation field
- 54680e5: Hide the received likes section in the inbox when dating is off
- 46dcb28: Render paragraph breaks in profile intro text
- 5402cee: Show the image preview with a progress spinner while a chat image uploads

## 0.101.0

### Minor Changes

- 8763489: Browse grid ranks profiles by activity, distance from home and dating compatibility instead of a fixed nearest-first order. The order is shuffled once per visit and stays stable while scrolling. The viewer's own card is no longer listed.

## 0.100.0

### Minor Changes

- 6c0295f: Show a "New messages" button instead of jumping to the bottom when a message arrives while reading the conversation history
- 29602cc: The "Send a message" button on a profile opens the conversation in the drawer (the draft with its conversation starter, or the existing conversation) instead of the message modal.
- 405666a: Conversations awaiting the partner's reply to the first message open from the conversation list, with the message input locked and a hint explaining the wait
- 0f83329: Profile photos can be restricted to eligible viewers (both dating, mutually compatible): a checkbox in the upload dialog keeps a photo out of every response except the profile detail view, the browse map and the browse list of such a viewer. The first photo a viewer gets is the primary, for the owner and eligible viewers too, even when it is restricted. Restricted photos are marked in the owner's gallery, and the "view as" dating toggle previews each audience's gallery.
- 96dbad4: Show a conversation starter in an empty message draft: the match or smile between the pair, the partner's interests and languages, and the one-first-message rule. The conversation header avatar shows the dating-eligibility ring.

### Patch Changes

- 405666a: Reject conversations and messages addressed to yourself (SELF_CONVERSATION) and show "This conversation does not exist." instead of a blank drawer when a conversation can't be opened
- d5732ce: Add missing translation for the interests placeholder on My profile (#1741)
- 5deaf72: Count each page once in Umami: pageviews now come from the router, so a back navigation is counted and the next page is no longer counted twice; events are recorded against the page the user is actually on
- bb1ddd5: Load a conversation once when a draft turns into a saved conversation, instead of fetching its first page twice
- 405666a: Messaging hardening: only active profiles can open a draft conversation, the self-conversation rule is enforced where conversations are created, stale conversation loads no longer replace the open one, load failures are told apart from missing conversations, and the awaiting-reply hint stays visible over a saved draft
- a56aea1: Keep the reading position in a conversation when older messages load, instead of jumping down the list
- df792e3: The message box shows no "Type your message here..." placeholder while it is locked waiting for the partner's reply.
  On larger screens the message box takes focus as a conversation opens; phones keep the keyboard closed.

## 0.99.0

### Minor Changes

- e9572f3: Unify email opt-in flags into one EmailPreference table with notifications, reminders and newsletter scopes; add a reminder-emails setting; remove the unused Listmonk subscribers endpoint
- 9eefcfd: Add an "Unsubscribe from all emails" button to the unsubscribe page

## 0.98.0

### Minor Changes

- cab4e53: Add a help button to the onboarding wizard: users who get stuck can message the admin profile, and the button pulses after a minute without progress. Messages to the admin profile are no longer held by the sender's trust flags. Unnamed senders show up there by email address
- 88e7d9c: Hide and unhide conversations in the inbox list. Hidden conversations move to the bottom and are muted, calls included, until you reply or unhide them. The turn badge moves to the corner and message previews fade out.

### Patch Changes

- f1e22b7: The back button during onboarding no longer restarts the wizard: the login → browse → onboarding redirects replace the history entry instead of adding one
- e06fcd3: New users no longer see the browse view flash up before onboarding: the session token marks users who haven't finished onboarding, and the router sends them there before anything renders
- 344c051: Temporarily hide the video call settings section in the settings dialog and the video call button in the message form, to fix the settings dialog layout on mobile screens
- c1a6a24: Remove the onboarding completion screen's unused profile event and handler

## 0.97.1

### Patch Changes

- 11a5723: Tell the user when city search fails or finds no matching place, instead of showing nothing
- f94c153: Mention the viewer's city in the "no one around" invite prompt and fix the Hungarian wording
- cf23a5a: Report city search and area-name lookup failures to GlitchTip, time out hung Photon requests after 10 s, and stop reporting empty city search results
- ddcdf59: Give the add-content speed-dial buttons solid backgrounds in the post/event/community type colours instead of transparent outlines

## 0.97.0

### Minor Changes

- 15212a8: Magic links: re-sending a login link reuses the still-valid token so earlier emails keep working, tokens stay valid for 120 minutes instead of 15, and a link opened in a browser that did not request it asks for the captcha instead of a Continue button, which Gmail's link checker clicked.

## 0.96.0

### Minor Changes

- 0a4fe58: Unsubscribe tokens can carry a narrow scope: a `nearby_signups` token turns off only nearby-signups emails, and the unsubscribe page says so. Tokens without a scope still turn off all notification email.
- 7836d6f: Let members edit their last message in a conversation until someone replies: pencil button on hover or the Up arrow key loads it into the composer, and the edit updates live on both sides without sending a new push or email notification.
- 83c1cc3: Call-to-action links in notification emails carry UTM tags (`utm_source=notification`, `utm_medium=email`, `utm_campaign=<email type>`) so Umami attributes visits to the email. Only the button is tagged: the copy-paste link and the plain-text part show the clean URL, and the login link is left untagged. A logged-out click keeps the tags on the login page, so Umami counts it there.

### Patch Changes

- 523ec36: Show "just now" instead of "in 0 seconds" on messages and posts that were just sent.
- b72655c: Umami no longer receives the magic-link login token or the unsubscribe token: a `data-before-send` hook removes them from each event's URL and referrer.
- 27fe90c: Remove the locate button from the browse map controls; the search bar's home button covers the same action
- 27fe90c: Fix map zoom/locate controls sitting partly under the nearby panel on mobile browsers, where the map was sized to `100vh` instead of the visible viewport

## 0.95.0

### Minor Changes

- a1902e2: Dating wizard: clearer intro copy, and the recap step previews how matches look on the map
- a1f996e: Onboarding: clearer dating-step copy, and the recap page shows how a dating match looks on the map and how to smile at them

### Patch Changes

- c877a77: Message dialog header shows the recipient as their map marker, with the match heart for potential dating matches
- 2620844: Hungarian copy calls the dating feature "Párkereső" everywhere
- bb38958: Map markers pick up a changed dating-match highlight after the viewer updates their dating preferences, without a reload
- b122ca7: Radio and checkbox list rows (relationship status, kids, gender, pronouns, dating preferences) toggle on a tap anywhere in the row
- 3aec2d5: Received-like avatars reuse the map's profile marker, so they show the match heart again

## 0.94.0

## 0.93.0

### Minor Changes

- d99817c: Map zoom and locate-home controls in the bottom-right corner, kept clear of the nearby-content panel

### Patch Changes

- ecc0d9b: Stack post card name, locality and date so the locality no longer overlaps the date on narrow screens; use compact Hungarian relative dates ("6 hónapja", "2 hete")
- 56e4a01: Use the shared `toGeoPoint` helper everywhere instead of a duplicate in the map utils

## 0.92.0

## 0.91.0

### Minor Changes

- 1914697: Show the community owner and a contact button in the community full view
- c52f430: Email link scanners that prefetch the magic link no longer spend the one-time token. Login is now `POST /auth/verify-token` (the GET route is removed). The magic-link page logs in straight away in the browser that requested the link, and anywhere else asks the user to click Continue first.
- 8efcd61: Show the entered email address on the magic link "check your email" screen and add an "Incorrect email?" link back to the login step

## 0.90.2

### Patch Changes

- 35c531e: Send auth failure codes in the Umami event name (`auth-token-failed:<code>`, `auth-magic-link-failed:<code>`) so each failure shows up as its own event

## 0.90.1

### Patch Changes

- 62ca597: Show the exit survey again after closing an account instead of redirecting to the login page

## 0.90.0

### Minor Changes

- 9414d76: Dark colour mode: follows the browser's preference, with a light/dark toggle in the profile drawer header. Map tiles follow the mode when `MAP_TILE_URL_DARK` is set.

### Patch Changes

- c7242c0: Give the API outage overlay the same light backdrop as the network offline overlay
- cbce5da: Remove the expired host-only session cookie migration (#1557)

## 0.89.0

### Minor Changes

- 0e21325: Tell a lost internet connection apart from an API outage: the "It's not you, it's us" overlay now only appears when the API is down while the user is connected, and a separate "You seem to be offline" overlay covers connection problems at the user's end. Gateway 502/503/504 answers are now recognised as an API outage. Both conditions are reported to Umami as `outage-api` and `outage-network` events.
- 94199ad: Exit survey: after picking a preset reason, the thank-you message comes with an optional comment box (asking what went wrong for technical issues) whose text is added to the stored answer
- 8ecb3c1: Return users to the page they were heading to after logging in: the deep link is carried through the magic link, both when arriving logged out and when the session expires mid-use
- c1d464f: Paste images from the clipboard into a conversation to send them as photo attachments

## 0.88.0

### Minor Changes

- e446b1b: Open photo attachments full screen from the conversation message list
- 0a87f88: Load the conversation list 20 at a time with infinite scrolling instead of fetching every conversation up front

### Patch Changes

- 0a87f88: Compute the unread-messages indicator on the server so it covers conversations beyond the loaded pages of the inbox
- edd968d: Re-encode PWA manifest icons as 8-bit PNGs so the installed Android app shows the logo on its splash screen; document SITE_SHORT_NAME and default it to SITE_NAME

## 0.87.0

### Minor Changes

- c46b36f: Track the account deletion funnel in Umami: open-delete-dialog, confirm-delete and exit-survey-sent (with the chosen reason)

### Patch Changes

- 23f73f8: Fix the exit survey sometimes being skipped after account deletion: a request failing late no longer redirects an already logged-out user to the login page

## 0.86.0

### Minor Changes

- 5f64646: Add Close Account feature — users can permanently delete their account from the Settings page (#807)
- 466d99a: Show a confirmation screen with a short exit survey after an account is deleted

## 0.85.1

### Patch Changes

- 69c7371: Show a plain silhouette for profiles without photos to all viewers, without the hidden-photo icon or hint

## 0.85.0

### Patch Changes

- bc9c39b: Set `Profile.hasFace` when any gallery image has a face, not just the primary.

## 0.84.0

### Patch Changes

- d6a7b0a: Share the dev-server media plugin between frontend and admin so admin can load profile photos

## 0.83.0

### Minor Changes

- 6a848fe: Zooming the map out below the grid button's minimum zoom (11) closes an open browse grid, so it is never left listing a wide area (#1565)

### Patch Changes

- 64376e2: Browse grid links open on the area in the link: the map now moves to a linked `bbox` as it loads, instead of listing the map's starting area (#1565)

## 0.82.0

### Minor Changes

- b08087f: Browse grid: name the map area in the header ("Szentendre & around") and add a location field that fits the map to the picked place (#1565)
- dc5c9b9: Browse grid: hovering a card highlights its pin on the map, and "show on map" pulses the pin (#1565)
- a41858e: Communities listed on a profile show all their details, like the community's own view: the website and email contact links and the copy/share toolbar
- c620e73: Browse grid refinements (#1565): type pills use the map layers' icons and colours; cards drop the distance line; event and community cards show only their name and a date or founding year, in the profile cards' overlay (or under the type's icon when there is no picture), with a darker overlay for contrast; event detail cards show the event name as a heading; content card pictures show their blurhash until they load; the community badge no longer covers the name; and the grid keeps its tags and map area when a detail is opened and closed, or the grid is reopened from the map
- b315f7e: Add the browse grid view: a grid overlay listing the people, posts, events and communities in the current map area, nearest first, opened from a "nearby" button on the map (#1565)
- 36dc26a: Map clusters that do not split any further open the browse grid instead of fanning out: the backend keeps clustering at max zoom, so overlapping pins stay one cluster icon there, and the marker spiderfier is removed (#1565)
- 37e7628: Browse grid links keep their filters: the tags and map area are in the URL (`/browse/grid?tags=…&bbox=…`), restored when a link is opened, via a new `GET /tags/by-ids` endpoint (#1565)
- 0469d34: The map's browse grid button only appears from zoom 11 (`BROWSE_GRID_MIN_ZOOM`), so the grid can't be opened over whole regions from the map (#1565)
- c025711: Potential dating matches are marked with a heart: on their map pin (next to the halo), on their browse grid card (with the same halo) and after the name in their full profile, labelled "Your dating preferences match". `GET /find/list` marks them with `highlighted` on profile items (#1565)

### Patch Changes

- 86d63b1: The browse grid opens straight onto the area the map shows: right after a pan it no longer lists the previous area first and then re-renders (#1565)
- b4a84fb: On phones, profile cards show the location under the name in a smaller size, so long names no longer run under it (#1565)
- cf6a582: The browse grid panel slides in and out like the profile drawer, with its close button at the right end of the header (#1565)
- 6b92565: The fade under the map's search bar is a fixed strip again: on phones it no longer stretches down with the stacked owner controls, and its empty area no longer blocks clicks on the "N nearby" grid button (#1565)

## 0.81.0

## 0.80.1

### Patch Changes

- 14805ba: Keep the content-hashed bundle files of the last 10 releases under `/assets/build/` on a persistent volume, so browser tabs opened before a deploy can still lazy-load their route chunks instead of failing with "Importing a module script failed". Production compose files should mount a named volume per frontend service at `/var/www/assets/build`.

## 0.80.0

## 0.79.0

### Minor Changes

- 738cd23: Onboarding photo step is now optional, with a warning before continuing without a face photo. Viewers whose profile has no face photo see a placeholder instead of other profiles' photos.

### Patch Changes

- 626ffc9: Show the photo's blurhash while profile images load in the map popover, toasts and thumbnails.

## 0.78.1

### Patch Changes

- 1f35d50: Fix onboarding and profile form crashing on iOS Safari < 16.4 by replacing the `regex` package with native Unicode regex literals in public name validation

## 0.78.0

### Patch Changes

- 64899da: Fix onboarding wizard clipping the Next button when many interests are selected on small screens
- 32a89b4: Fix location and language dropdowns being clipped in the onboarding wizard
- ed1f7df: Fix crash in ViewAsDropdown when the owner profile has not loaded yet (GlitchTip #112)

## 0.77.0

## 0.76.1

### Patch Changes

- 3a1b701: Add an `rsvp-button` class to the event RSVP button so deployments can restyle or hide it via custom.css

## 0.76.0

### Minor Changes

- 57a5a81: Admin API for importing events from external feeds: list/create/delete events keyed by external source and id, and upload images on behalf of a profile and discard unattached ones. Imported events keep a link to their external page, shown on the event card
- 73c2fca: Show a profile's posts, events and communities stacked below the public profile

### Patch Changes

- d0f1870: Let tall events scroll in the desktop detail panel instead of being clipped

## 0.75.2

### Patch Changes

- 6389772: Render own profile in dating mode when dating is active on load

## 0.75.1

### Patch Changes

- 6f7efd3: Open each site in its configured locale instead of the browser's language, and apply the account's saved language after login

## 0.75.0

### Minor Changes

- 404186d: Add an optional `FALLBACK_LOCALE` env var for the locale used when a requested language has no translations. Defaults to `en`; a value without translations degrades to `en` rather than failing.

### Patch Changes

- 232984d: Pick the initial language from the browser's full `navigator.languages` preference list instead of only its first entry, so a visitor preferring `['de-AT', 'de', 'en']` gets English rather than the fallback (#995).
- abbdd5b: Normalize `User.language` to a supported locale at every write boundary (signup, self-service update, admin update), instead of only validating it on read. Fixes prototype-pollution-shaped `in appLocales` checks in the admin route and the frontend i18n store.

## 0.74.0

## 0.73.1

### Patch Changes

- 979478e: Fix language tags on other profiles showing in English instead of the GUI locale after a hard refresh

## 0.73.0

### Minor Changes

- 980f1f9: Filter the nearby features list by the map's layer selection

### Patch Changes

- 016b9eb: Remove the posted-by profile thumbnail and name from CommunityCard's meta row, leaving only the ViewerToolbar

## 0.72.1

### Patch Changes

- 22ba218: Add detail-panel class to BottomSheet in DetailPanelOrchestrator

## 0.72.0

### Minor Changes

- e331066: Add an optional long-form description plus contactUrl and contactEmail to communities, editable in the community form and shown on the community detail view. The community name is now a dedicated field above the description.

### Patch Changes

- 13d6aae: Expose UserContent tag slugs as a `data-tags` attribute on nearby-feature cards and the post, event, and community content cards (#1513).

## 0.71.0

### Minor Changes

- bb96ff1: Load a runtime `/custom.css` stylesheet for local branding/theming, shipped as an empty placeholder so deployments can override it with a Docker bind mount without rebuilding the image.

### Patch Changes

- 4ba6452: Point LanguageSelector at the vendored Multiselect component and drop the `github:peterzen/vue-multiselect` dependency, completing the multiselect vendoring migration. The GitHub tarball was unreachable from restricted-egress environments, which aborted `pnpm install` before the linking step and left the workspace without any resolvable dependencies.
- 887d65d: Make `.btn-rounded` own its own box so every circular icon button renders at the same size. The message composer's mic, call and attach-image buttons were three different shapes: the class only set width and height, so the padding it inherited from whichever Bootstrap size class a caller added changed the icon size, the button shrank when it sat next to a wider flex sibling, and the attach-image button's `w-100 h-100` overrode the fixed size entirely.

  Also fix the post editor's attach-image button, which was drawn by styling the layout wrapper around the button rather than the button itself. `AttachImageButton` now takes a `buttonClass` and passes it to the real control, which removes a duplicated circular-button rule in favour of the shared `.btn-icon`, and it lays the upload button and its thumbnails out in a row at the start of the form field, which the old markup only achieved as a side effect of the wrapper's fixed height.

- 332285b: Fix profile panel not scrollable when opened from conversation detail (#1515)

## 0.70.0

## 0.69.3

### Patch Changes

- 33b6d03: Track Umami events for login flow failures: magic-link send failures, expired/invalid/malformed token verification failures and post-login bootstrap failures

## 0.69.2

### Patch Changes

- a429de6: Add a junk-folder hint below the check-email message on the magic-link screen (en, hu).

## 0.69.1

### Patch Changes

- 8304ca9: Remove the poster profile thumbnail from the event card meta row

## 0.69.0

### Minor Changes

- 2a9a95e: Add image attachments to the message composer via ContentImageButton (#1495)
- 1f05d86: Slim messaging payloads: narrow `MessageDTO.sender`, `ConversationSummary.partnerProfile`, and `ConversationDraftSummary.partnerProfile` to a new `MessageProfileRef` shape (`id`, `publicName`, single-image `profileImages`). Drops `location` and every-image-variant duplication from message/conversation responses and `ws:new_message` payloads — the inbox list, message bubbles, and new-message toast only ever rendered the first image's thumbnail. Backend Prisma includes are scoped to a single `profileImages` row per profile on the messaging paths. (#1369)
- 980553a: Extract the post visibility toggle into a shared VisibilityToggle component and use it consistently across the post, event, and community edit dialogs.

### Patch Changes

- eaaf874: Extract ImageEditor logic into a useImageEditor composable and introduce
  AttachImageButton, replacing ContentImageButton across messaging, posts,
  events, and communities. Inline thumbnails now expose a hover X-overlay
  for quick removal without opening the modal.

## 0.68.0

### Minor Changes

- e9b9851: Search now includes events and communities alongside posts, surfaced as separate sections in the omnibox.

## 0.67.1

### Patch Changes

- 495d3df: Replace ApiErrorOverlay illustration with transparent mid-grey PNG (#1491)
- 5bd5558: Split `ProfileContent` into a lean read-only component and an `EditableProfileContent` wrapper that injects edit fields via slots. Public/conversation views no longer load the edit-field machinery or form editor bundles.
- ff99530: Tidy button and avatar utility classes (#1490)

## 0.67.0

### Minor Changes

- 30b5e23: Show attendee avatars on EventCard detail view; refresh list after RSVP/cancel.

## 0.66.0

### Minor Changes

- 8a0b552: Add RSVP / attendance for events (GOING and MAYBE backend, GOING-only UI toggle on EventCard). Creators auto-attend; cancel is hard-delete.

## 0.65.0

### Patch Changes

- f037987: Show ViewerToolbar (copy/share/contact) on user-owned community, event, and post cards.

## 0.64.0

### Minor Changes

- d366047: Add ContentImageButton to post/event/community edit dialogs. Images can now be uploaded during create (staged locally, attached on save) and during edit (immediate attach). Abandoned uploads are GC'd best-effort on dialog close. Adds `userContent.image_button.{label,modal_title}` i18n keys to `@opencupid/shared` (en + hu).
- 98eab1b: Display user-content images on post/event/community cards and map popups
- f852990: Separate image upload from gallery attach. `POST /image` now returns the
  created image only; gallery membership is managed via the new
  `POST /image/me/attach`, `POST /content/:contentId/image/attach`, and the
  corresponding detach endpoints. `POST /content/:contentId/image` is removed.
- f852990: Generalize image attachments: extract `Image` model from `ProfileImage`, add `UserContentImage` join, and expose `/api/content/:contentId/image/*` endpoints for post/event/community galleries.

### Patch Changes

- 49c369c: Fix MyProfile owner drawer crashing on first paint with `TypeError: can't access property 0, props.images is undefined` when opening before profile data has loaded.
- 870a247: refactor(userContent): polish map popups, lift OwnerToolbar, strip dead emits
- 9f25081: chore(settings): tighten vertical spacing in Settings panel
- 725bb3b: Clear userContent store on logout
- 3b1f7d5: Restore image delete buttons in user-content image editor (posts/events/communities).

## 0.63.1

## 0.63.0

### Minor Changes

- e4dc613: feat(community): add Community user-content GUI surface — card, full-view, edit dialog, map icon + popup, speed-dial pill, layer toggle, and routes (#TBD).
- 6415c7f: GUI iteration on top of the Community feature (#1454):
  - Tonal accent-color system (theme.scss): new `--bs-event` and `--bs-community` semantic tokens with formula-derived `-light` variants. Community map marker restyled to a colored circle with the embracing-figures icon.
  - MapLayerControl: 2x2 grid with per-kind semantic outline colors (outline-event, outline-community, outline-post-it).
  - Speed-dial refactored with @floating-ui/vue: placement auto-adapts to viewport room (opens upward by default, downward when there's no room above), repositions on scroll/resize. SpeedDial and UserContentCreateSpeedDial extracted as reusable components; the latter exposes triggerClass/actionClass props for re-skinning per call site.
  - Owner-drawer toolbar gains the create speed-dial alongside the Inbox and Profile buttons.
  - After any post/event/community CRUD, the BrowseProfiles map invalidates its cluster cache and refetches via a new `usercontent:mutated` bus event.
  - Hungarian translations for the community.\* i18n namespace (#1456).

- a6c8853: Bump Node runtime baseline from 22 to 24. Updates Dockerfile base images,
  GitHub Actions matrices, devcontainer image, `@tsconfig/node22` →
  `@tsconfig/node24`, and `@types/node` to 24.x across the workspace. Held
  back from the latest 25.x line because Node 24 is the current LTS.
- 83f964f: Add a `community` user-content kind with a nullable `yearFounded` attribute. Refactor the cluster point-properties type to reuse the canonical `UserContentKind`, and tighten the polymorphic dispatch sites to exhaustive switches so future kinds fail compilation when unhandled. Also documents the eight-stage process for adding a new user-content type in `docs/user-content-howto.md`.
- a6c8853: Migrate to zod 4 and zod-prisma-types 3.5.x. Update central validation utilities to use `z.flattenError` and `z.treeifyError`. Adjust `z.ZodType` generics to the new 2-arg signature.
- 3b17fda: NearbyFeatures shows mixed posts, events, and communities from the viewport in one strip, with per-kind teaser components. /content/posts/bounds is removed; the unified /content/bounds endpoint is the single source.

### Patch Changes

- a6c8853: Remove the deprecated `@types/dompurify` dev dependency. DOMPurify v3 ships
  its own types, so no replacement is needed.
- fd0b872: Replace singleton geocoding Pinia store with per-instance `useGeocoder` composable so concurrent call sites (SearchBar, LocationSelector) no longer share results.
- 2645f61: Conversation list previews now show only the first paragraph of a message.
- a6c8853: Bump patch and minor versions across the monorepo (Renovate-style catch-up):
  vue 3.5.34, vitest 4.1.5, fastify 5.8.5, @sentry/_ 10.52, axios 1.16,
  bullmq 5.76.6, prettier 3.8.3, eslint 10.3.0, typescript-eslint 8.59.2,
  @vueuse/_ 14.3.0, @playwright/test 1.59.1, dompurify 3.4.2, dotenv 17.4.2,
  ioredis 5.10.1, sass 1.99.0, ws 8.20.0, `zod-prisma-types` 3.3.11
  (emits zod-v4 syntax, paired with the zod 4 migration in this stack),
  plus other patch bumps. No major versions.
- a6c8853: Bump dev tooling-only major versions: turbo 2.9.10, npm-run-all2 8, nyc 18,
  c8 11, tsc-watch 7, rollup-plugin-visualizer 7, chrome-devtools-mcp 0.25,
  @sentry/cli 3.4, @lingual/i18n-check 0.9. No runtime impact.
- 57d08e1: Remove orphaned i18n keys from `packages/shared/i18n/{en,hu}.json` that were no
  longer referenced by any `t()`/`$t()` call in the codebase.
- cb9ce1a: Shrink generated zod schemas: enable `createInputTypes = false` + `useMultipleFiles = true` on `zod-prisma-types`. Drops ~96% of generated LOC (18 155 → 723 lines across 62 small files). No runtime behavior change; 14 type-only imports migrated to deep paths to work around upstream issue #249.

## 0.62.0

### Minor Changes

- 7b36663: Event-GUI suite: speed-dial create-event entry, unified my-content list (posts + events), event-marker click-through on browse map, venue field, ViewerToolbar with share/copy/attend actions, and calendar export (.ics download + Google Calendar).
- 076f790: Bump Node runtime baseline from 22 to 24. Updates Dockerfile base images,
  GitHub Actions matrices, devcontainer image, `@tsconfig/node22` →
  `@tsconfig/node24`, and `@types/node` to 24.x across the workspace. Held
  back from the latest 25.x line because Node 24 is the current LTS.
- 57b320d: Server-side filtering for the social map's people/posts layers. Adds a `kinds` query parameter to `/find/clusters` and `/find/cluster-leaves`, and replaces the planned client-side layer toggle with a button-group `<MapLayerControl>` that drives a refetch on change.
- 807f8db: UserContent polymorphism via class-table inheritance. Posts move under a unified `/api/content` API; adds Event as a second content kind. (#1445)

### Patch Changes

- d3a47b4: Remove the deprecated `@types/dompurify` dev dependency. DOMPurify v3 ships
  its own types, so no replacement is needed.
- e4b5b5f: Bump patch and minor versions across the monorepo (Renovate-style catch-up):
  vue 3.5.34, vitest 4.1.5, fastify 5.8.5, @sentry/_ 10.52, axios 1.16,
  bullmq 5.76.6, prettier 3.8.3, eslint 10.3.0, typescript-eslint 8.59.2,
  @vueuse/_ 14.3.0, @playwright/test 1.59.1, dompurify 3.4.2, dotenv 17.4.2,
  ioredis 5.10.1, sass 1.99.0, ws 8.20.0, plus other patch bumps. No major
  versions; `zod-prisma-types` held at 3.2.4 (3.3.x emits zod-v4 syntax).
  Also drops the unused `@google-cloud/translate` backend dependency.
- af5ae98: Bump dev tooling-only major versions: turbo 2.9.10, npm-run-all2 8, nyc 18,
  c8 11, tsc-watch 7, rollup-plugin-visualizer 7, chrome-devtools-mcp 0.25,
  @sentry/cli 3.4, @lingual/i18n-check 0.9. No runtime impact.
- 645e053: Silence Vue lifecycle warnings in messaging view-model specs by mounting a host component before invoking the composables (#1448)
- cac9a63: Revert UserContent backend abstraction (#1406) and frontend `useUserContentActions` composable (#1407). Wire format unchanged. Clears the way for a class-table-inheritance redesign tracked in `docs/superpowers/specs/2026-05-08-user-content-polymorphism-design.md`.

## 0.61.0

### Minor Changes

- a401891: Match click in the inbox opens the conversation-detail view instead of the send-message modal, with a redesigned like popover and extracted interaction-context endpoint. See PR description for full details.

### Patch Changes

- b448f07: bundle: chunk consolidation, sentry tree-shake, asset trims
- 73b99c3: Eliminate duplicate profile preview and dating-prefs fetches when opening the owner drawer.
- fd9249e: Add HMR support for i18n JSON files (no full page reloads on translation edits)

## 0.60.0

### Minor Changes

- ab92ac2: Redesign the like popover with a button-pair anonymous/revealed toggle, add a "you smiled at X" confirmation toast, and split tracking into create/update/like-back events.
- 47bab10: Extract interaction context from public profile DTO into a dedicated `GET /interactions/context/:targetId` endpoint, owned by `useInteractionStore` on the frontend.

## 0.59.3

### Patch Changes

- f1b3480: Replace Umami init polling with a load-event promise so identify/track calls before the script loads are queued reliably and silently dropped on script load failure rather than hanging.

## 0.59.2

### Patch Changes

- 27b17ef: Rebrand the "like" feature as "smile" in user-facing copy (HU + EN). Heart icon swapped for smiling-emoji.svg in InteractionButtons. Like feature behavior is unchanged.
- 7792f81: Always mount the BrowseProfiles map, falling back to a default centroid when the viewer profile lacks coordinates (#1420)

## 0.59.1

### Patch Changes

- cbbda28: Allow the cross-domain bouncer script in index.html under CSP via a sha256 hash in script-src.

## 0.59.0

### Minor Changes

- a5061b7: Extract Sentry init into `lib/sentry.ts` and instrument empty geocoder results with `Sentry.captureMessage`.
- 61bfd37: Add Umami event tracking for onboarding wizard steps, login email submission, and search bar to capture richer engagement data.

### Patch Changes

- 16dbfa3: Tighten Settings view layout: remove empty fieldset placeholders, swap legend for h6, tighten responsive margins, smaller form-hint typography.
- 1292a46: Hide scrollbar on MyProfile component scroll container
- b23675d: Restore CSP and other security headers on SPA-served paths. nginx's per-location `add_header` was suppressing the server-level stack on every HTML response.

## 0.58.0

### Minor Changes

- ee1f1d2: The browse map now zooms in when a location is picked from the search bar, or when a post is clicked in the NearbyFeatures strip below the map.
- cf3a624: Extract `useUserContentActions` composable and refactor `postStore` to setup syntax. Generic CRUD/fetch action set is now reusable for future content stores (e.g. Event). All public store property and action names preserved — no consumer changes.

### Patch Changes

- c23bdfe: Smoother browse map on pan/zoom and marker hover, plus fix `api:offline` firing spuriously when in-flight popup/cluster fetches were aborted.
- 0b900d2: Disable browser auto-translation to prevent crash on Chrome iOS when a Hungarian user landed on the app and Chrome's translator wrapped Vue-rendered text nodes in `<font>` tags, causing Vue's renderer to recurse infinitely.

## 0.57.0

### Minor Changes

- bdea6c5: Hide "My turn / Their turn" badges on admin-initiated conversations.
- e5847c6: Add Umami analytics

## 0.56.0

### Minor Changes

- d440626: Replace MaxMind with self-hosted observabilitystack/geoip-api for IP-based location lookup. The backend `/location` endpoint now returns lat/lon alongside country (configurable via `GEOIP_API_URL`), and the frontend uses the resolved location to bias Photon geocoder suggestions toward the user's region.
- 897f2a9: Require email at registration; remove phone-only auth path. Migrates existing phone-only users to placeholder emails (`<userId>@phone.migrated.local`).
- 35fbd9d: Add one-click email unsubscribe per RFC 8058. Notification emails now carry a `List-Unsubscribe` / `List-Unsubscribe-Post` header and a footer link to `/unsubscribe/:token?lang=<locale>`. The token is a stateless HMAC of `(userId, emailHash)` with a 2-day TTL, signed with a dedicated `UNSUBSCRIBE_SECRET` so it cannot be reused for authentication. New `User.emailNotificationsOptIn` flag gates all suppressible email types and is exposed as a Settings checkbox; magic-link login emails are always sent and do not include unsubscribe metadata. Closes #1376.

## 0.55.4

### Patch Changes

- 19eacdd: Block public access to \*.map files via nginx; sourcemaps remain in image for Sentry upload only.
- 7988b8f: Use `ref()` instead of `reactive()` for v-model bindings in onboarding view to silence `@vue/compiler-sfc` warnings (#583)

## 0.55.3

### Patch Changes

- e5e2eb0: Include `apps/frontend/package.json` in the nginx runtime image so CI can read the shipped version directly from the image.

## 0.55.2

### Patch Changes

- a3c2100: Fix correctness gaps in the messaging quarantine state machine: self-view no longer leaks `canMessage=true` / a stale conversationId; mutual matches now promote held PENDING conversations to ACCEPTED and insert the missing recipient participant; and the sender's own held PENDING is now visible to their `canMessage` check. Also drops the top-level `conversation` field from `PublicProfileWithContext` (#1388) — it leaked raw `status: "PENDING"` and duplicated `interactionContext` policy. Refactors `computeSendOutcome` to a status-keyed switch with TS-enforced exhaustiveness.
- 0e0bcc9: Remove 26 orphaned Vue components from apps/frontend/src/features (and their co-located tests/stubs).
- afbb490: UX & dev-ergonomics tweaks:
  - Raise like rate limit from 5/min to 25/min so QA scenarios on mutual-match flows aren't throttled.
  - Raise scope-toggle rate limit from 1/day to 5/day so users (and dev/QA) aren't locked out after a single accidental toggle.
  - `PublicProfile.vue`: hide the `<ProfileInteractions>` row (message/like buttons) when the viewer is the target of the profile they're looking at. Belt-and-suspenders frontend guard for the self-view case already gated server-side via `interactionContext`.
  - `publicNameValidation.ts`: lower the minimum public name length from 4 to 3 characters so 3-letter names (e.g. "Joe") are valid.
  - `DatingModeDropdown.vue`: drop the `expanded` toggle class — the grid is now always shown when the dropdown is open, removing a redundant nested expand state.

## 0.55.1

## 0.55.0

### Patch Changes

- 92769e1: Fix "Take Photo" button opening the gallery instead of the camera in Firefox/Android (#234). The image upload input now uses MIME-type values in `accept` so the `capture` attribute is honored across browsers.
- bd1b660: Bump @sentry/vue to 10.50.0, disable Replay session sampling on iOS-affected routes, revert OsmPoiMap sentry-block band-aid (#1373)
- 265f7d2: Silent cookie migration to domain-scoped **session/**refresh cookies ahead of SPA subdomain split. Every authenticated response now sets the new domain-scoped cookie shape (driven by `appConfig.DOMAIN`) and emits a delete for the legacy host-only variant, so active users are migrated in-place without being logged out (#1351)

## 0.54.0

### Patch Changes

- 6443471: Restore end-to-end rate limiting on API routes:
  - Re-register the `./plugins/rate-limiter` plugin so per-route `rateLimitConfig(...)` options are enforced again. The registration was dropped in PR #287 (Map view, 2025-09-01), which left every rate-limited route silently unlimited.
  - Return `ApiError`-shaped 429 responses (`{ success: false, message }`) so frontend handlers that narrow on `success === false` recognise them correctly.
  - Route the 429 toast through the `bus` + `AppNotifier` pattern (new `api:rate_limit` event) instead of having the error-classification utility reach for `useToast` directly. The toast copy moves to the translated `uicomponents.error.rate_limit` key (en + hu), and a stable toast id collapses repeat 429s during a burst into a single on-screen notice.

- ce4fac0: Fix initiator's own profile appearing in their own match list after a like-back, and stale "received like" entry lingering after the like becomes mutual.

## 0.53.4

## 0.53.3

### Patch Changes

- 44e9f6e: chore(frontend): update map-bg.png asset
- 927e102: feat(frontend): move OG tags + brand labels to landing /pages/

## 0.53.2

### Patch Changes

- 831ba7a: Remove inline Vue landing page. The public landing at `/` now lives in the separate `opencupid/landingpages` repo and is served by Traefik to anonymous visitors; authenticated visitors skip it and go straight to the SPA.
- 2ea540c: fix(frontend): tighten posts UI and offcanvas widths

## 0.53.1

## 0.53.0

### Patch Changes

- fb932d2: Break cross-brand login redirect loop by making \_\_o cookie stamping authoritative on both /send-magic-link and /verify-token, and removing the direct-redirect bypass for /auth and /magic-link in the frontend inline redirect script.
- 82cc2c3: Tag frontend Sentry events with `frontend_origin` set to `__APP_CONFIG__.DOMAIN`, so dashboards/alerts are brand-attributable without URL parsing.
- ea34fd3: Inline script in `index.html` reads the `__o` cookie and redirects to `/_migrate?to=<path>` when the user's origin brand hostname differs from the currently served hostname. Skips mid-auth flows (`/auth`, `/magic-link`, `/_migrate`). Runs before the Vue bundle loads to avoid races and uses `location.replace` so the redirected URL does not become a back-button entry.
- 7c0e11a: fix(frontend): adjust ShareDialog shadow and disable autofocus
- 71d17e0: Unblock frontend Docker build: give `DOMAIN` in the shared appConfig schema a `'localhost'` default so build-time parsing (where runtime env isn't exposed) no longer fails. Runtime `DOMAIN` is still injected by `envsubst` at container start from `.env`, and the backend continues to enforce a non-empty `DOMAIN` via its own schema. Updates the corresponding unit test and removes the now-redundant `DOMAIN: "ci.local"` workaround from the CI workflow.
- 1e5287b: Hide title and hint when email magic-link token error is shown (#1337)

## 0.52.1

### Patch Changes

- 5d4f582: Add post indicator overlay to profiles with collocated posts

## 0.52.0

### Minor Changes

- b098972: NearbyFeatures strip now fetches posts directly from `/posts/bounds` so clustered posts are no longer hidden from the panel. The `/posts/bounds` response shape changed from `PublicPostWithProfile[]` to the lighter `PostSummary[]` (matches what the strip needs; no existing production consumer relied on the richer shape).

## 0.51.0

### Minor Changes

- edc0027: Add NearbyFeatures panel on browse map — a bottom offcanvas showing nearby posts from the current map viewport as post-it teaser cards. Supports horizontal wheel-to-scroll in collapsed state and a wrap-grid layout when expanded. (#1315)

### Patch Changes

- 3563a73: Tighten MapPoi.id and related map-layer types from `string | number` to `string`, removing redundant coercions.
- 507130d: Fix transient focus-outline artifact on BOffcanvas panels (NearbyFeatures, DetailPanelOrchestrator). BootstrapVueNext auto-focused the panel root on open, painting a 2px focus-visible outline above the panel edge until the first state change moved focus away. Passing `:focus="false"` opts out of the auto-focus for these persistent/secondary panels where the ring isn't needed.

## 0.50.0

### Minor Changes

- ba3507b: Add relative timestamp to message bubbles (#1307)

### Patch Changes

- dab0675: Decrease font size of message-sent confirmation text (#1306)

## 0.49.0

### Minor Changes

- aa26b35: Route-driven shell with unified detail panel orchestration: named Me/Browse/Inbox/Conversation routes replace query-param redirects, panel lifecycle centralizes in DetailPanelOrchestrator, browse map renders PostFullView for posts and clamps flyToMarker to MAP_MAX_ZOOM (#1265)
- 86042f7: refactor: replace nginx ingress with Traefik v3 reverse proxy (#1293)
- e04618d: Replace SwipeModal with custom BottomSheet component using BOffcanvas + useSwipe
- 9f954f2: ContactFormPanel: show waiting-for-reply state when user already initiated contact (#1279)
- 0c1cb89: Search & profile panel UI polish: fix scroll chain in MyProfile drawer, restructure SearchBar with outside-click dismiss, robust touch detection for map markers, and various layout improvements
- 377e74b: Retire the persistent SocialMatchFilter model in favour of ephemeral, client-side browse filtering. Tag selection now lives in a session-only Pinia store and is passed to bounds/cluster queries via a `?tagIds=` query param. The location input becomes a flyTo-only control that no longer filters results. The legacy `GET/PATCH /find/social/filter` endpoints remain as deprecated no-op shims so stale frontends keep working until all clients are updated.
- 21778ac: Search omnibox in the browse pill: a single input that searches in parallel across tags, profiles, posts, and geocoded locations. Selecting a result navigates to the detail panel and flies the map to the picked location.
  - Frontend: extracts SearchInput / SearchResults / ProfileChipList; geocoding is biased to the viewer's country and capped at 5 candidates; type-safe Bootstrap-Vue-Next variant augmentation (incl. a `post-it` color for post chips).
  - Backend: `PostSummary` and `ProfileSummary` now carry `location: LocationDTO` so the client can fly the map to a result; `extractLocation` shared across mappers.

- b12ebbc: Unify map browse endpoints into single clustered response with mixed profile+post clustering (#1284)
- f1b71af: Auth page visual polish: glassmorphism login dialog, map background, responsive logo, and extract shared AuthLayout component

### Patch Changes

- e46b4ab: Fix map popup click not reaching profile navigation handler
- d5e2c47: Fix panel layout spacing in DatingPrefs, EditPostDialog, and Settings views
- d847866: Clean up tsconfig files: fix TS 5.9 deprecations, remove redundant config, fix Docker build (#1283)
- 127c36e: Extract ContactFormPanel to encapsulate the "initial contact" send-message + success-state UX previously duplicated across PostCard, SendMessageDialog, and MatchPopup
- 02a46a0: Initialize map directly at user's location instead of world view + flyTo, avoiding double tile load on cold start
- a789c67: UI polish: fix OwnerDrawer specificity/breakpoint so responsive widths apply, clip x-overflow on SwipeModal panel so PostIt drop-shadow no longer leaks a horizontal scrollbar, vertically center Settings form with `safe center`, fix DatingModeDropdown BPopover writeback that re-opened the popover on collapse, teleport-disable the fullscreen image modal so it paints above SwipeModal's top layer, deterministic teardown of PostCard's inline send-message state
- f156bf4: Remove dead profileList pipeline and fix double bootstrap in BrowseProfiles
- acbceaf: Fix Sentry Replay stack overflow on iOS by excluding Leaflet map from DOM serialization (#1281)
- efc2c9d: Remove deprecated endpoint shims and dead code, rename browse endpoints (#1294)
- b7c15c0: Fix mobile error overlay flash on tab switch by adding visibility-aware offline detection
- 64b56d4: Browse: replace lonely-alert with shared ShareDialog offcanvas (#1300)
- ac27d7f: Fix stale map/filter state after onboarding completion (#1267). Moves `/onboarding` out of `AuthLayout`'s children and into its own top-level `OnboardingLayout` sibling, so navigating between onboarding and the main app causes the other layout to unmount — destroying any cached `AppShell` state (`<KeepAlive>`) from a pre-redirect mount. Previously, a freshly-registered user's transient `BrowseProfiles` mount would cache `matchFilter=null` and an uninitialized map centered on `[0,0]`, and that broken state was preserved through the onboarding wizard via `<KeepAlive>`, leaving the filter bar blank and the map stuck at world zoom on return.
- c4a0175: Architectural cleanup: DRY up BoundsQuerySchema, move osmPoiMap into features/map, consolidate browse composables into single view-model
- 7a5acd5: Fix sidebar leak over onboarding view and retire the posts sidebar. The PostsSidebar teleport into AuthLayout's shared slot was surviving KeepAlive deactivation in AppShell, bleeding stale DOM onto the Onboarding route during the fresh-login redirect hop. Removes PostsSidebar entirely and restores the pre-refactor dual-hook (onMounted + onActivated) onboarding guard in BrowseProfiles so keep-alive re-entry is handled.
- 5e52956: Update i18n translation files with new keys and sorted entries

## 0.48.0

### Minor Changes

- 6ba95f9: Add diagnostic checkpoint events at key onboarding flow stages via Sentry/GlitchTip

## 0.47.0

### Minor Changes

- 2200a56: Integrate OpenReplay session replay tracker with optional OPENREPLAY_PROJECT_KEY and OPENREPLAY_INGEST_POINT config vars
- 34c0da4: Add server-side map clustering with supercluster for browse profiles map

### Patch Changes

- d90d4d6: Fix infinite image upload retry loop caused by ERR_BAD_RESPONSE being treated as a network error, and tolerate minor JPEG spec violations in Sharp image processing

## 0.46.1

### Patch Changes

- 2190b30: Fix RecordFetchError when loading Hungarian locale on stale cached bundles (#1247)

## 0.46.0

### Patch Changes

- a2acd2d: Disambiguate kids form labels and dating profile tab title (#1246)

## 0.45.1

### Patch Changes

- bb845d3: Restore Rubik Variable font with Latin Extended-A charset; fixes Hungarian Ő/ő/Ű/ű rendering (#1242)
- 9a64ef3: Widen message bubbles and fix paragraph spacing in MessageList (#1241)

## 0.45.0

### Patch Changes

- 5cb0c05: Fix auth session logout bugs (#1231 follow-up)
  - scope logout to current session only — remove tokenVersion bump that was invalidating all other active sessions across devices
  - reset bootstrap singleton on auth:logout so a re-login in the same app lifetime re-fetches the profile
  - replace hard redirect (window.location.href) on refresh failure with bus-driven router navigation to eliminate race with Vue lifecycle

## 0.44.1

### Patch Changes

- bc41c10: Landing page update

## 0.44.0

### Patch Changes

- d1d0c5c: Replace Redis/Lua media auth with nginx-jwt-module for JWT signature verification on /user-content/ requests; fix post-onboarding 401 caused by session deletion on profile activation; fix refresh request 415 error caused by missing Content-Type header

## 0.43.0

### Minor Changes

- 405fb4f: Replace HMAC media auth with Redis session checking; migrate JWT from localStorage to cookie

## 0.42.2

### Patch Changes

- d630b58: Fix image carousel nav buttons closing fullscreen modal and eliminate open-flicker on non-zero slide

## 0.42.1

## 0.42.0

### Minor Changes

- aa771a3: Clean up postStore: add Zod response validation, StoreResponse pattern, deduplicate query params, fix post visibility toggle (#1216)

### Patch Changes

- b6ff61c: Fix i18n for time-ago rendering in PostCard (#1204)
- af127a2: Fix offcanvas close-animation flash by replacing BOffcanvas with native Bootstrap Offcanvas JS

## 0.41.1

### Patch Changes

- e490dac: fix: Fetch conversation data on mount

## 0.41.0

### Minor Changes

- ba4e4b3: Fine tune translated strings

### Patch Changes

- d7f0582: Show common languages between sender and recipient in SendMessageForm
- fbe8641: Update @vueuse/core, @vueuse/components, and @vueuse/integrations from 13.5.0 to 14.2.1

## 0.40.2

## 0.40.1

### Patch Changes

- 706abf0: Simplify layout system: add container-content class, remove FluidColumn, widen Navbar, eliminate repeated main boilerplate (#1199)

## 0.40.0

### Minor Changes

- 5671563: Extract IntrotextLanguageChooser component and sort languages by current GUI locale

### Patch Changes

- 6aacc26: Fix language labels rendering in English instead of GUI locale on first mount
- 186042e: Remove explicit envsubst variable list so new config vars no longer need manual sync (#1181)
- 64ccee5: Fix TagSelector so parent can override the taggable prop via attrs

## 0.39.3

### Patch Changes

- 54ff24d: Replace MAPTILER_API_KEY with MAP_TILE_URL — configure the full tile URL (including API key) in .env instead of assembling it in code
- 57f36f0: Fix spiderfied post-it map markers not opening post modal (#1183)

## 0.39.2

### Patch Changes

- 4b5059b: Fix location search dropdown not showing results due to GEOCODING_ALLOWED_COUNTRIES and FRONTEND_URL not being substituted in docker-entrypoint.sh
- c47e3f3: fix: migrate map tiles from deprecated HERE legacy API to HERE Maps v3 (#1182)

## 0.39.1

### Patch Changes

- 63e0917: Gate DevAutoLogin component on DEV_AUTH_BYPASS_ENABLED runtime flag to prevent 404s when the backend bypass endpoint is not enabled
- f3bbb0b: Fix modal backdrop to render as light/frosted-white instead of dark (#1162)
- a2795a2: Fix redirect to /onboarding being skipped after fresh registration due to two races: fire-and-forget auth:login event and KeepAlive skipping onMounted

## 0.39.0

### Minor Changes

- 5b651d2: Replace map pin with mini post-it marker on /posts map, fix per-instance icon cache collision between posts and profiles map (#1174)

### Patch Changes

- c82187c: feat: clean up ShareDialog — inline URL as code element, single-row layout, QR code full width, vertical centering
- b2d67f9: feat: move posts view mode toggle to floating pill, freeing filter bar space
- d3d9185: perf: inline fonts as base64 data URIs in CSS bundle to eliminate font swap substitution

## 0.38.0

### Minor Changes

- dbca451: Tag selector dropdown: elevation shadow when active, tag cloud dims while dropdown is open
- 1428077: Add configurable country allowlist for geocoding search results (#1155)
- 09eb088: IntrotextEditor: show full language name and flag icon in language tabs, with a help popover (#1160)

### Patch Changes

- 8b87f9a: Remove orphaned dating_mode_view_hint_inactive i18n key reference from ViewAsDropdown
- 139b18e: fix: open ShareDialog fallback when Web Share API is blocked in Edge (#1161)
- 884ef10: fix: sort exact geocoding matches first and cancel stale requests (#1157)

## 0.37.0

### Minor Changes

- d44e9c3: Add PWA launch_handler to route Android magic-link taps into installed app, and add in-app install banner using beforeinstallprompt (#1100)
- 2c344ba: Browse empty state: inline CTA with native share (#1153)

### Patch Changes

- 248eb94: Re-render map results when matchFilter changes on BrowseProfiles activation (#1152)
- a5ba79e: Sync i18n JSON files to Tolgee export baseline (key reordering, remove empty footer placeholders)
- c3b93b4: Hide language chooser in IntrotextEditor when user has only one language
- c9fc246: Refresh conversation list when a profile is blocked from any view (#1150)
- 2c32ef3: Refactor PublicProfile: lift store ownership to view, simplify component to pure presenter (#refactor)

## 0.36.1

### Patch Changes

- 4b8ca61: Invalidate bounds cache when filter is updated

## 0.36.0

### Minor Changes

- dc597ed: Refactor push notifications: extract utility to lib/utils, move subscription logic to dedicated Pinia store, derive checkbox state from browser permissions, add DELETE /push/subscription endpoint with rate limiting, auto-cleanup stale 410 subscriptions (#push-refactor)
- bd123b7: Show received non-anonymous likes with profile thumbnails, extract like card components (#1145)
- 32c61eb: Fix mobile cluster tap opening popup instead of zooming, increase map icon sizes 25%, cap maxZoom at 12, style popup close button (#1141)

### Patch Changes

- 275054d: Debounce offline detection to prevent false-positive error overlay on app-switch

## 0.35.2

### Patch Changes

- 1c24aeb: Shuffle UserHome profile grid ordering per session for variety

## 0.35.1

### Patch Changes

- 8554ef5: Fix landing page not being scrollable on any viewport
- 8215025: Fix font substitution for Hungarian ő/ű characters by importing full unicode-range font subsets

## 0.35.0

### Minor Changes

- f6b1419: Optimize production bundle: fix NODE_ENV for Vite builds, async Sentry, lazy flag-icons, devtools leak fix (#1134)

## 0.34.0

### Minor Changes

- 0f08f23: Optimize OsmPoiMap performance: diff-based marker updates, debounced bounds emission, parallel API fetches, icon caching, and expanding-bounds cache

## 0.33.1

### Patch Changes

- bbad7c6: Fix TypeError crash when profileImages is undefined in ImageCarousel (#1131)

## 0.33.0

### Minor Changes

- 7bfe60a: Replace vector tiles with raster-only map layer and style attribution overlay
- 14d6529: Extract TagFilterSelector component and fix map double-render on tag filter change (#1129)

### Patch Changes

- c2c9939: Simplify messageStore by extracting helpers, unifying send methods, and using $reset() (#1124)
- f305f0e: fix: eliminate duplicate API calls in dating preferences and messaging views
- 8942422: Fix ghost-click popup on touch spiderfy of map clusters
- 3b74a21: Prevent Leaflet flyTo NaN crash when map container has zero dimensions (#1125)
- 0e8ea9b: UX fixes: hide carousel nav for single images, close fullscreen on click, fix settings layout wrapping, fix default scope in edit mode

## 0.32.1

### Patch Changes

- 6803aac: Fix Vue errors not being captured by Sentry due to errorHandler race condition

## 0.32.0

### Minor Changes

- ebcb3ee: Refactor geocoding: extract provider abstraction, add Nominatim support

### Patch Changes

- c7c0cdd: Extract OsmPoiMap pure utility functions into testable mapUtils module, move component into osmPoiMap/ subdirectory, and fix Invalid LatLng (NaN, NaN) crash

## 0.31.0

### Minor Changes

- aa839bc: Extract ConversationView into standalone route (#messaging-extract)
- 5434faf: Responsive navbar layout: bottom tab bar on mobile, top navbar on desktop (#1107)
- 1f8f079: Add splash screen with logo and gradient background for improved first paint experience

### Patch Changes

- bb77996: Misc UI tweaks: fix dating prefs scrollable layout, scope watcher, dropdown auto-close, IntrotextEditor hard-reload bug, and DatingEligibleProfileSchema null birthday validation (#1115)
- 89c3cda: Skip redundant PATCH /users/me language sync on hard reload
- 1427660: Messaging UI cleanup: extract SendModeSelector and EmptyView components, remove unused i18n key

## 0.30.0

### Minor Changes

- 1af0822: Generalize map marker icons via iconComponent prop, add post map pin icons, remove geolocation code from posts

### Patch Changes

- dda231a: Pull vite-plugin-vue-mcp from fork with MCP transport fixes
- f3203a7: Fix Docker build by copying patches directory before pnpm install
- f7e7bc1: Add favicon notification dot using Tinycon (#1103)

## 0.29.0

### Minor Changes

- 956853f: Extract dating wizard and prefs into standalone routed views (#1096)

### Patch Changes

- 9e21523: Fix dating preferences not persisted during onboarding and dating wizard flows (#1094)

## 0.28.0

### Minor Changes

- c551cf4: Responsive UserHome layout with dynamic TagCloud sizing (#1088)
- 8feb0cd: Dating wizard intro overlay, nav consistency fix, and i18n extraction (#1087)

## 0.27.0

### Minor Changes

- ecc179d: Dating prefs dialog: disable preferences link until onboarded, add birth year i18n display (#1082)

## 0.26.0

### Minor Changes

- dfb52c4: Add anonymous like flag and received likes interaction UX (#1077)
- 68b5c54: New matches logic: isNew filter, dating profile modal, session hasActiveProfile sync (#1064)
- d04192b: Refactor MyProfile secondary nav: extract ViewAsDropdown and DatingModeDropdown components, add dating prefs refresh on update

### Patch Changes

- 8b9a770: Fix hasKids/prefKids preference labels, match logic, and layout overflow on small screens
- 86a1145: Pin VueUse to 13.x to fix WebSocket not connecting after async bootstrap
- d9122e9: Fix language preview dropdown not showing when user speaks languages the app UI isn't translated into
- 1352d33: Suppress message toast notifications while Messaging view is open (#1079)
- 8ed85f1: Fix inbox empty state overlay showing on top of received likes teaser
- 24365e5: Consolidate duplicated app locale maps into shared registry, fix language name fallback to English

## 0.25.0

### Minor Changes

- 363a514: Extract ProfileChipList component, add ReceivedLikesTeaser, and improve messaging view layout (#1061)
- b40ff65: Add vue-mcp integration for live Vue component/store debugging via MCP
- 1b4494b: Dev-only OTP bypass: render a "Continue" button on the magic-link page that auto-fetches and verifies the latest token, skipping Mailpit

### Patch Changes

- 321b82c: Fix avatar click inside spiderfied map clusters not opening popup (#1061)

## 0.24.0

### Minor Changes

- fec9d54: Improve map clustering UX: fix spider interaction, popup stability, hover effects, staggered marker rendering, and KeepAlive for browse view

### Patch Changes

- e1bd8b7: Fix visual inconsistencies in browse filter bar multiselect components (#1059)
- da2cf1a: Remove debug console.log/console.debug statements and dead commented-out code
- 5aac8b5: Add dev-inspector-mcp Vite plugin for AI-powered visual debugging in dev mode

## 0.23.1

### Patch Changes

- 410d77f: Consolidate opt-in settings defaults and schema derivation (#990)
- 739c442: Remove unused files: dead icon scripts, orphan stores/services, and relocate stray logo asset (#1056)

## 0.23.0

### Minor Changes

- 2599d97: Extract userStore from authStore and clean up PATCH /users/me to language-only with Zod validation (#997, #982)

### Patch Changes

- d62a7a2: Derive map center from profile location and remove "Anywhere" fallback for lonely-country profiles (#1045)
- 0fafc9b: Show an interest tag cloud during onboarding
- fd0b0b5: Fix `this._map is null` crash in MaptilerLayer after map destroy (#1035, #1026)
- f5159a2: Fix LocationSelector dropdown rendering behind Leaflet zoom controls (#1049)
- 74d134f: Fix multiselect dropdown clipping inside modals (#1039)
- 4f56456: Defer map:ready until tiles render to keep placeholder visible during load (#1046)
- e779c66: Fix missing viewerProfile injection on public profile hard refresh (#1048)

## 0.22.0

### Minor Changes

- c99e129: Add geo-boundary filtering for map-based profile browsing (#1032)

### Patch Changes

- 37a9cd0: Fix blurhash placeholder not rendering in ImageCarousel (#1029)
- 8fb9ef1: Fix rendering of POI items on the map

## 0.21.0

### Minor Changes

- 31516c3: Token-only auth verification: magic links now work across browser contexts (#1017)
- edf5250: Posts UI improvements

### Patch Changes

- b08f77a: Fix duplicated spinners in Settings
- cd096b3: Move appConfig schema to shared/zod, simplify runtime config plugin (#1010)
- 1b94fcf: Fix OTP form flash on magic link redirect (#1013)
- 29c053b: Add layer filter to Photon geocoding API to prevent country-only results in LocationSelector (#1019)

## 0.20.0

### Minor Changes

- cc8252c: Integrate Tolgee in-context editing via vue-i18n compatibility shim (#971)

### Patch Changes

- c60b4f2: Fix auth ID input field not accepting user input due to conflicting v-model and :value bindings (#969)
- 4a3ca99: Remove unnecessary fallback values from SITE_NAME constants where defaults are already guaranteed by strong typing.
- 09d7b58: Implemented several UX fixes in the authentication, registration and onboarding flows.

## 0.19.10

### Patch Changes

- fb36113: Add release automation, tighten PR checks

## 0.19.9

### Patch Changes

- 665d437: Implement validation on publicName in onboarding
- 997cf21: Fixed some tech debt in translation infra

## 0.19.8

### Patch Changes

- f07d5f0: Fix production build - share vite.common

## 0.19.7

### Patch Changes

- 4d4da9d: Improve email template
- 45581f3: Fix hardcoded sentry tracePropagationTargets option
- 77b43d9: Dev server cleanups

## 0.19.6

### Patch Changes

- a58f108: Fix TagCloud exceptions in a newly deployed site
- 782ec3d: Add Dockerfile environment variables to suppress pnpm/prisma update notifications during image builds.

## 0.19.5

### Patch Changes

- 99802bd: Fix LocationSelector close-on-select behavior and map zoom persistence (#878)

## 0.19.4

### Patch Changes

- 87bedb9: Refactor update detection and API offline detection
- a519521: Added opt-in checkboxes to Onboarding wizard sequence

## 0.19.3

### Patch Changes

- 903e180: Minor refactoring
- f83a371: Replace maildev with mailpit for local email capture

## 0.19.2

### Patch Changes

- 3624003: Fix frontend not recovering from ApiError after docker compose pull + up (#880)

  Root cause: nginx cached the old container IP at startup; after container hot-swap the IP changed and nginx returned 502 indefinitely. Added Docker's embedded DNS resolver (`127.0.0.11 valid=10s`) and switched all `proxy_pass` directives to use variables so nginx re-resolves service hostnames after container replacement.

  Secondary fix: WebSocket now reconnects automatically when `api:online` fires (previously autoReconnect gave up after 3 retries and was never re-attempted).

## 0.19.1

### Patch Changes

- 7fc8f03: Fix CI docker build
- 7904623: Improve accessibility of map clusters (#881)

## 0.19.0

### Minor Changes

- bc3e49e: Fix OG tags baked at build time — substitute them at container startup via envsubst (#885)

## 0.18.0

### Minor Changes

- b537c96: Add PNG raster tile fallback for OsmPoiMap when WebGL is unavailable (#872)

### Patch Changes

- 18b25c7: Fix flaky authStore test: bump @vitest/coverage-v8 to match vitest@4.0.18, add afterAll cleanup for module-scope stubs in test files, and restore api adapter and window.location in api-refresh tests (#856)
- d81bb63: Fix invalid OTP returning 401 (now 422) and improve OTP input UX (#870)
- c7b4ee3: Pre-populate TagSelector dropdown with viewer's profile tags as initial suggestions (#862)

## 0.17.2

### Patch Changes

- 7aca55a: 841/#843 (browse/map fixes)
- 7aca55a: #855 (version display)

## 0.17.1

### Patch Changes

- 1c20615: WS ticket refresh fix

## 0.6.2

### Minor Changes

- Minor fixes, updates and chores.

## 0.6.1

### Patch Changes

- Dependency updates

## 0.6.0

### Minor Changes

- Introducing map view

## 0.5.1

### Patch Changes

- 35ec87e: Initial release
- 2418b9f: Dependency updates
