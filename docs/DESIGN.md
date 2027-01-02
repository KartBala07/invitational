# Design

## Shape

One Convex project serves everything: the database, the functions, and the built site.

- `convex/access.ts`: the only role checks. `requireOwner`, `requireOrganizer`, `requireQueuer`, `getStaff`. Replace this file to change sign-in.
- `convex/auth.ts`, `convex/invAccounts.ts`: sign-in, on Convex Auth 2.
- `convex/inv*.ts`: one file per feature. `convex/invLib/`: pure rules and shared helpers (encryption, tokens, limits, validation, time).
- `src/features/invitational/`: React pages, in folders by area. `shared/` has the page, row, form and confirm pieces.
- `tv/`: the TV page. Plain HTML and a small script for Chromium 53. Shares no code with the React app.
- `tests/convex`, `tests/unit`, `tests/ui`.

## Roles

`owner` > `organizer` > `queuer`. "Queuer or volunteer" in the plan is one role, because they can do the same things.

## Rules every function follows

1. First line of a staff function is a `require…` call. Public functions say why they are public.
2. Every function has `args` and `returns` validators. Return named fields, never a whole row.
3. Public endpoints **return** failures. Throwing rolls back the rate-limit count. Staff functions may throw with `fail()`.
4. Only organizer functions may touch `invContacts`. A queuer, TV or public response never has a contact field.
5. Tokens are 256 bits, stored as hashes, and have an expiry and an off switch. They travel after `#` in links.
6. Mutations log to `invHistory` with no contact details, tokens, or public text.

## Queue

Matches have an `order` (1, 2, 3...). `invQueue` holds the order on the field, the order being queued, and a `version`. Every tap sends the version it saw. If the version has moved on, the tap does nothing and the page says so. Convex runs mutations as if one at a time, so two taps move one match. Each step is saved with the state before it, which is what Undo restores.

Each alliance always has three places, and an empty one is `null`. `teamsIn` lists the teams that are really in a match. `invQueue.changePlace` swaps one place of the match that is queuing, and the other teams keep their Here marks.

## Ready list and making a match

`invTeams.readyAt` is when a team went on the list. Being put in a match or checking out takes it off. `convex/invLib/ready.ts` holds the rules: fewest matches played first, then who was ready first, and never a team that is on the field, queuing or in a coming match. "Played" is worked out from the queue's steps, so Undo corrects it. `invReady.makeMatch` checks all of this again when it saves, so of two people adding the same teams, one succeeds and the other is told why.

## Check-in

The QR link is `/c#token`. A phone check-in goes to `invCheckIns` as `waiting`, or `needsLook` if the team isn't known or accepted. It never changes details the team already has. Staff confirm, and only then does it count as met. A repeat says "already checked in" and nothing more. Staff can type a pit while confirming. If another team that is here has it, nothing is saved until they choose "Use it anyway".

Checking out sets `checkedOutAt`, takes the team off the ready list and frees its pit. If the team is still in a coming match, the page says which. Its contact details stay until the usual deletion.

## TV

The TV page calls `POST /api/tv/pair/start` and gets a six-character code to show, plus a private poll token. It calls `POST /api/tv/pair/poll` until an organizer approves the code, then receives a board token. It asks `GET /api/tv/board` every 3 seconds with header `X-TV-Token`. The reply is exactly the `Board` type in `convex/invLib/board.ts`.

| Call | Success | Failure |
| --- | --- | --- |
| `pair/start` | `{code, pollToken, expiresAt}` | 429 |
| `pair/poll` `{pollToken}` | `{status: "waiting"}`, `{status: "approved", token}` or `{status: "expired"}` | 400, 429 |
| `board` | `Board` | 401 means unpaired: forget the token and show a new code |

## Site and headers

`convex/invSite.ts` serves the built files with a strict Content Security Policy, no framing, `noindex` and `no-referrer`. `/tv` has its own policy. `/api/health` reports that the database answers and whether the keys are set, as yes or no.

## What visitors can see

`invVisitors.day` is the only source for the day on `/event`, and its answer is an explicit list: the "Before you come" text, the schedule's titles and times, and on the day the matches by team number. Names of teams and people, pits, issues and contacts are never in it. It doesn't show cancelled blocks, and it shows nothing once the event is over.

## Time

The event has a date and a time zone. Blocks and shifts are minutes after local midnight, so moving the date moves the day. Every page shows event time, not phone time.

## Two websites

One server, two websites built from this repository:

| Website | Page file | Addresses | For |
| --- | --- | --- | --- |
| Team app | `index.html`, `src/main.tsx` | `/`, `/signin`, `/join`, `/setup`, `/app/*` | Team members, signed in |
| Visitors | `visit.html`, `src/visit.tsx` | `/c` (QR code), `/register`, `/t`, `/event` | Visiting teams, no account |

`convex/invLib/sites.ts` decides which addresses are for visitors. The visitors' website contains no team page and no link to one (`tests/unit/two-sites.test.ts`). What they send reaches the team app at once. The server checks every call, whichever website it comes from.

## Look

Neutral white and near-black, Geist font, shadcn/ui on Base UI, thin lines, plain rows, status in words, 44 px targets, written fresh here. Lime green is used for the logo, for teams that are here and for progress. One raised panel on a page marks what matters most. A tinted row marks something a person must act on.

- **Theme:** Light, Dark or System, in the menu and on the sign-in and visitors' pages. `public/theme.js` applies it before the first draw. Printing is always light. The TV is always dark.
- **Logo:** only the team's Lime, in lime green, black or white. Never stretched, and tilted by 20° or not at all.
- **Motion:** short entrances, and signals along the circuit tracks. It stops when the device asks for less motion.
