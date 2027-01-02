# Merge guide

For Mike, or whoever moves this into a team app. Nothing here has been done to a team system: this was built separately, without reading any private team code. What it says about the Grove comes from the public `@frc1678/grove-sdk` README.

**Short version:** the event-day part is worth taking (queue, TV board, check-in, schedule, issues). Leave the accounts. Every backend table and module starts with `inv`, so names shouldn't clash. All permission checks go through one file, `convex/access.ts`.

## What it does

| Part | Who uses it |
| --- | --- |
| Queue: call, skip, jump, undo, mark teams here, swap a team, ready list, make the next match | Queuers, on a phone |
| TV board, paired with a code, no account on the TV | Everyone in the queuing room |
| Registration, waitlist, team cap, fee and forms, CSV in and out | Organizers |
| Check-in from a QR code, no account needed, confirmed by staff with a pit, and check-out | Teams and Event Admin |
| Public event page: schedule, and matches on the day | Visitors |
| Schedule with the current delay and ways to catch up | Organizers, all staff can read |
| Issues, announcements, shifts, Home (`invToday`) | All staff |

## Tables

| Table | Holds | Take it? |
| --- | --- | --- |
| `invEvent` | The one event: name, date, time zone, cap, most people, fee on or off, "Before you come" | Yes. Add an event id here if you run several |
| `invTeams`, `invContacts`, `invCheckIns` | Teams (with when each was ready and checked out), encrypted contacts, check-ins waiting for staff | Yes |
| `invCheckInCodes`, `invTeamLinks` | Hashes of QR and private links | Yes |
| `invMatches`, `invQueue`, `invQueueSteps` | Matches (three places per alliance, `null` when empty), the queue's place, and steps for Undo | Yes |
| `invTvs`, `invTvPairings` | Paired TVs and codes waiting to pair | Yes |
| `invBlocks`, `invIssues`, `invIssueEvents`, `invAnnouncements` | The day | Yes |
| `invShifts` | Shifts and who is on them | Probably not. See Volunteers |
| `invHistory` | Who did what, without personal details | Yes, or write to your own log |
| `invUsers`, `invSetup`, `invInvites` | This app's accounts | No |

## Functions

Each module has the public functions for one page. Names ending in `*` are internal.

| Module | Functions |
| --- | --- |
| `invQueue` | `state choices callNext skip jump setHere changePlace undo` |
| `invReady` | `state setReady makeMatch`, the ready list and the next match from it |
| `invVisitors` | Public: `day`, for the event page |
| `invMatches` | `list preview save add edit remove` |
| `invBoard` | `board*`, the only source of TV data. Its shape is fixed in `invLib/board.ts` |
| `invTv` | `list approve rename unpair`, and the web routes under `/api/tv/` |
| `invCheckIn` | Public: `codeInfo submit`. Staff: `waiting needsLook confirm dismiss attachToTeam checkInAtDesk undoCheckIn checkOut undoCheckOut checkInContact newCode turnOff codeStatus` |
| `invTeams`, `invRegistration`, `invTeamLinks` | The team list, public registration, private team links |
| `invSchedule`, `invToday`, `invIssues`, `invAnnouncements`, `invVolunteers` | The day |
| `invRetention` | `deleteContacts* deleteOldLinks*`, run daily |
| `invAi` | Optional AI help: `available rankFixes draftEmail summarizeDay start*`. Off without a key. Leave behind, or swap in the team's own AI setup |
| `invAccounts`, `invStaff`, `invDemo`, `invHealth` | Accounts, demo data and a health check. Leave behind |
| `invSite` | Serves the pages. Keep it only for the TV. See "What the kept parts depend on" |
| `invEvent`, `invHistoryLog` | Event settings, used by most modules, and the history page |

## Replace the sign-in

1. Follow the SDK's own setup: `groveAuthConfig()` in `convex/auth.config.ts`, and its sign-in pieces in the frontend. Then the Grove's users arrive instead of `invUsers`.
2. Rewrite `getStaff` and the three `require…` functions in `convex/access.ts` on top of the SDK's `groveUser(ctx)`, `isManager` and `userInGroup`. Nothing else refuses anyone. Three places also read `me.role` to decide what to show: `invSchedule.ts`, `invToday.ts` and `invVolunteers.ts`. Keep a `role` on what `getStaff` returns and they work as they are. A possible mapping, which is yours to decide:

   | Here | Means | In the Grove |
   | --- | --- | --- |
   | `owner` | Settings, staff, demo | `isManager` |
   | `organizer` | Everything else, including contacts | `userInGroup`, with a group for the people running the event |
   | `queuer` | Queue, issues, schedule. **Never contacts** | Any active member (`requireActiveUser`) |

3. Change `v.id("invUsers")` in the schema to the way your app refers to a person. Fields: `handledBy`, `createdBy`, `approvedBy`, `reportedBy`, `ownerId`, `people` and `by`. The compiler lists every place.
4. Delete `invAccounts.ts`, `invStaff.ts`, `invDemo.ts`, `auth.ts` and `SETUP_CODE`. In `src/features/invitational/accounts/`, delete everything **except** `SettingsPage.tsx` and `HistoryPage.tsx`. In `SettingsPage.tsx`, remove `DemoSection`.
   - The pages learn who is signed in from `shared/useMe.ts`, which calls `invAccounts.me`. Add a small `me` query of your own that returns `getStaff(ctx)`'s `name` and `role`, or null, and call that instead.
   - In `invEvent.ts`, delete the loop that moves event codes in `invUsers`. In `invRetention.ts`, take `invInvites` out of `LINK_TABLES`, `deleteOldLinks` and its default.
   - `StaffLayout.tsx` and `routes.tsx` are this app's menu and addresses. Use your own, and keep `PageProblem` and `ConnectionNote` around the pages.
5. Keep the role tests. They run functions as every role, so they will tell you if the new checks let someone through. First rewrite the `staff()` helper in `tests/convex/setup.ts`: it signs in through `invAccounts.signInWithCode`, which step 4 deletes. Make it return `t.withIdentity(...)` with the identity your sign-in produces.
   - Delete the tests for what you deleted: `accounts`, `accounts-review`, `staff` and `demo`.
   - These other tests also call account code or read account tables, so cut or rewrite those parts: `announcements`, `history`, `issues`, `queue`, `retention`, `schedule`, `security-core`, `settings`, `today`, `volunteers`, `ready`, `arrive-leave` and `visitors`. Keep every check on who may do what.

**People without Grove accounts** still need four things, which don't depend on the sign-in: public registration, the check-in QR code, private team links and the TV. They use their own random tokens.

## Volunteers and Outreach

Outreach already handles volunteers, hours and credits. This app keeps only shifts, names and gaps, and records no attendance. Best choice: leave `invShifts`, `invVolunteers` and the Volunteers page behind, and have Today read its gaps from Outreach. Only `invToday.ts` needs the change.

## What to leave behind

- Accounts, invites, event codes and setup.
- Demo data, the web app's own hosting, and the deploy workflow. **The TV page still needs hosting**: see the next section. `scripts/deploy` refuses to deploy over another app, and that is on purpose.
- `src/components/ui`, if your app has the same shadcn components. The pages use standard ones.

## What the kept parts depend on

- **Rate limits.** `invLib/limits.ts` needs the `@convex-dev/rate-limiter` component. Add `app.use(rateLimiter)` to your `convex.config.ts`.
- **Settings.** Declare `DATA_KEY` in `convex.config.ts`, as ours does, and set it before saving any contact.
- **TV routes.** Copy the three `/api/tv/` routes from `convex/http.ts` into yours.
- **The TV page.** `scripts/build-tv.ts` turns `tv/` into `tv.html` and two files. The page calls `/api/tv/...` on its own address, so it must be served from the same address as those routes. The simplest way is to keep the `@convex-dev/static-hosting` component and `invSite.ts` for the TV only: route `/tv` and `/assets/tv-*` to `serveSite`, and upload the build on each deploy.
- **TV updates.** `invBoard` reads the current build's id from that component, and a TV moves to the new page when the id changes. `/tv?v=...` must be sent with `max-age=60`, and the two files as `immutable`. If you host the page another way, return your own build id in `invBoard.ts` and keep those headers, or a TV can lose its board during an update.
- **Daily jobs.** `convex/crons.ts` has three: delete contacts, delete old links, delete expired TV pairings.
- **Modules that use each other.** `invMatches` uses `invQueue`. `invReady` uses `invQueue`, and `invTeams` and `invToday` use `invReady`. `invCheckIn` also uses `invQueue`. `invVisitors` uses `invEvent`, `invQueue` and `invSchedule`. `invCheckIn` and `invRegistration` use `invTeams`. `invBoard` uses `invQueue`, `invEvent` and `invAnnouncements`. `invAnnouncements` uses `invIssues`. `invToday` uses `invSchedule`, `invIssues` and `invVolunteers`. `invTeamLinks` uses `invTeams` and `invAnnouncements`.
- **Pages.** `tapGuard`, `focusKeeper` and `takeUrlToken` start in `src/main.tsx`. The last one takes secret links out of the address bar, so run it before anything else. The Queue page needs the `.bottom-bar` and `.bar-space` rules in `src/index.css`, and the pages use its `attention` and `alliance` colors.

## Security notes

Full details are in [SECURITY.md](SECURITY.md).

- **`DATA_KEY` encrypts contact details.** Set it once and keep a copy. If it's lost, the saved contacts can't be read. Encryption protects against a leaked database, not against someone who holds both the database and the server's settings.
- Contacts are deleted 30 days after the event by `crons.ts`. Move the cron too.
- The TV gets only what `invLib/board.ts` lists. Keep that rule if you add to the board.
- Public functions **return** failures. If one throws, Convex rolls back the count of failed tries, and the limit stops working.
- Tokens are 256-bit, stored as hashes, and travel after `#` so they don't reach server logs.
- The TV page is plain HTML for old browsers, has no account, and must not be wrapped in the SDK's sign-in.
- The security headers come from `invLib/headers.ts`. A team app needs its own content policy, for example if it uses Sentry.

## Suggested order of small pull requests

`invReady.ts` and `invVisitors.ts` were added after this list was tried out. Take `invReady.ts` in step 2, because `invTeams.ts` and `invToday.ts` need it later, and `invVisitors.ts` after the schedule in step 7.

Each one builds on the ones before it. On January 1, 2027 an independent reviewer built all nine in order inside a made-up host app. The app code in steps 1 to 8 type checked. The tests needed the edits described above. Nobody has run them inside a real team app or with the real Grove SDK.

1. All the `inv*` tables you keep (empty ones do no harm), your sign-in in `access.ts`, the shared rules in `convex/invLib` with their unit tests, and the rate-limiter component. No pages.
2. `invEvent.ts`, `invHistoryLog.ts`, `invQueue.ts` and `invMatches.ts` with the test helper and their tests. The files in `shared/`, and the Matches, Settings and History pages. Two tests in `queue.test.ts` use `invBoard`, so move them to step 4.
3. The Queue page.
4. The TV: pairing, board, page, its hosting and routes, and the backend files `invAnnouncements.ts` and `invIssues.ts` that the board needs. From `crons.ts`, only the TV job. **After this one you can run a queuing room**, once teams are in `invTeams`.
5. The backend for teams and contacts: `invTeams.ts`, `invRetention.ts` and the other two daily jobs. Review this one most carefully.
6. Check-in, registration and team links, with the team pages and the public pages.
7. Schedule and Today, with `invVolunteers.ts`, which Today reads.
8. The issues and announcements pages.
9. Volunteer gaps read from Outreach, then remove `invVolunteers.ts` and update `today.test.ts`, which calls it.

## Known differences from a team app

- One event at a time. There is no event id on the tables.
- No email or Slack. Links are copied and sent by hand.
- It follows the team's look from the public SDK but doesn't use the SDK's components.
