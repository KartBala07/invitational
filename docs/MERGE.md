# Merge guide

For Mike, or whoever moves this into a team app. Nothing here has been done to a team system: this was built separately, without reading any private team code. What it says about the Grove comes from the public `@frc1678/grove-sdk` README.

**Short version:** the event-day part is worth taking (queue, TV board, check-in, schedule, issues). Leave the accounts. Every backend table and module starts with `inv`, so names shouldn't clash. All permission checks go through one file, `convex/access.ts`.

## What it does

| Part | Who uses it |
| --- | --- |
| Queue: call, skip, jump, undo, mark teams here | Queuers, on a phone |
| TV board, paired with a code, no account on the TV | Everyone in the queuing room |
| Registration, waitlist, team cap, fee and forms, CSV in and out | Organizers |
| Check-in from a QR code, no account needed, confirmed by staff | Teams and the pit desk |
| Schedule with the current delay and ways to catch up | Organizers, all staff can read |
| Issues, announcements, shifts, Today | All staff |

## Tables

| Table | Holds | Take it? |
| --- | --- | --- |
| `invEvent` | The one event: name, date, time zone, cap | Yes. Add an event id here if you run several |
| `invTeams`, `invContacts`, `invCheckIns` | Teams, encrypted contacts, check-ins waiting for staff | Yes |
| `invCheckInCodes`, `invTeamLinks` | Hashes of QR and private links | Yes |
| `invMatches`, `invQueue`, `invQueueSteps` | Matches, the queue's place, and steps for Undo | Yes |
| `invTvs`, `invTvPairings` | Paired TVs and codes waiting to pair | Yes |
| `invBlocks`, `invIssues`, `invIssueEvents`, `invAnnouncements` | The day | Yes |
| `invShifts` | Shifts and who is on them | Probably not. See Volunteers |
| `invHistory` | Who did what, without personal details | Yes, or write to your own log |
| `invUsers`, `invSetup`, `invInvites` | This app's accounts | No |

## Functions

Each module has the public functions for one page. Names ending in `*` are internal.

| Module | Functions |
| --- | --- |
| `invQueue` | `state choices callNext skip jump setHere undo` |
| `invMatches` | `list preview save add edit remove` |
| `invBoard` | `board*`, the only source of TV data. Its shape is fixed in `invLib/board.ts` |
| `invTv` | `list approve rename unpair`, and the web routes under `/api/tv/` |
| `invCheckIn` | Public: `codeInfo submit`. Staff: `waiting needsLook confirm dismiss attachToTeam checkInAtDesk undoCheckIn checkInContact newCode turnOff codeStatus` |
| `invTeams`, `invRegistration`, `invTeamLinks` | The team list, public registration, private team links |
| `invSchedule`, `invToday`, `invIssues`, `invAnnouncements`, `invVolunteers` | The day |
| `invRetention` | `deleteContacts* deleteOldLinks*`, run daily |
| `invAccounts`, `invStaff`, `invDemo`, `invSite`, `invHealth` | Accounts, demo data and hosting. Leave behind |

## Replace the sign-in

1. Follow the SDK's own setup: `groveAuthConfig()` in `convex/auth.config.ts`, and its sign-in pieces in the frontend. Then the Grove's users arrive instead of `invUsers`.
2. Rewrite `getStaff` and the three `require…` functions in `convex/access.ts` on top of the SDK's `groveUser(ctx)`, `isManager` and `userInGroup`. Nothing else checks a role. A possible mapping, which is yours to decide:

   | Here | Means | In the Grove |
   | --- | --- | --- |
   | `owner` | Settings, staff, demo | `isManager` |
   | `organizer` | Everything else, including contacts | `userInGroup`, with a group for the people running the event |
   | `queuer` | Queue, issues, schedule. **Never contacts** | Any active member (`requireActiveUser`) |

3. Change `v.id("invUsers")` in the schema to the way your app refers to a person. Fields: `handledBy`, `createdBy`, `approvedBy`, `ownerId`, `people` and `by`. The compiler lists every place.
4. Delete `invAccounts.ts`, `invStaff.ts`, `invDemo.ts`, `auth.ts`, the `accounts/` pages and `SETUP_CODE`.
5. Keep the role tests. They run every function as every role, so they will tell you if the new checks let someone through.

**People without Grove accounts** still need four things, which don't depend on the sign-in: public registration, the check-in QR code, private team links and the TV. They use their own random tokens.

## Volunteers and Outreach

Outreach already handles volunteers, hours and credits. This app keeps only shifts, names and gaps, and records no attendance. Best choice: leave `invShifts`, `invVolunteers` and the Volunteers page behind, and have Today read its gaps from Outreach. Only `invToday.ts` needs the change.

## What to leave behind

- Accounts, invites, event codes and setup.
- Demo data, static hosting and the deploy workflow. `scripts/deploy` refuses to deploy over another app, and that is on purpose.
- `src/components/ui`, if your app has the same shadcn components. The pages use standard ones.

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

Each one works by itself and can be reviewed alone.

1. Shared rules in `convex/invLib` with their unit tests. No tables and no pages.
2. Event and matches, with your sign-in in `access.ts` and the role tests.
3. The queue, with its two-taps-at-once tests.
4. The TV: pairing, board and page. **After this one you can run a queuing room.**
5. Teams and contacts with encryption and the 30-day deletion. Review this one most carefully.
6. Public check-in, registration and team links.
7. Schedule and Today.
8. Issues and announcements.
9. Volunteer gaps, read from Outreach.

## Known differences from a team app

- One event at a time. There is no event id on the tables.
- No email or Slack. Links are copied and sent by hand.
- It follows the team's look from the public SDK but doesn't use the SDK's components.
