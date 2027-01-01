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

## Check-in

The QR link is `/c#token`. A phone check-in goes to `invCheckIns` as `waiting`, or `needsLook` if the team isn't known or accepted. It never changes details the team already has. Staff confirm, and only then does it count as met. A repeat says "already checked in" and nothing more.

## TV

The TV page calls `POST /api/tv/pair/start` and gets a six-character code to show, plus a private poll token. It calls `POST /api/tv/pair/poll` until an organizer approves the code, then receives a board token. It asks `GET /api/tv/board` every 3 seconds with header `X-TV-Token`. The reply is exactly the `Board` type in `convex/invLib/board.ts`.

| Call | Success | Failure |
| --- | --- | --- |
| `pair/start` | `{code, pollToken, expiresAt}` | 429 |
| `pair/poll` `{pollToken}` | `{status: "waiting"}`, `{status: "approved", token}` or `{status: "expired"}` | 400, 429 |
| `board` | `Board` | 401 means unpaired: forget the token and show a new code |

## Site and headers

`convex/invSite.ts` serves the built files with a strict Content Security Policy, no framing, `noindex` and `no-referrer`. `/tv` has its own policy. `/api/health` reports that the database answers and whether the keys are set, as yes or no.

## Time

The event has a date and a time zone. Blocks and shifts are minutes after local midnight, so moving the date moves the day. Every page shows event time, not phone time.

## Look

The same as the team's other apps: the neutral palette, Geist font, shadcn/ui on Base UI and the shared header from the **public** `frc1678/grove-sdk` theme, written fresh here. No code from a private repository. Plain rows, thin lines, status in words, 44 px targets. A tinted row marks something a person must act on. Light and dark follow the device.
