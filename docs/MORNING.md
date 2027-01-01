# Good morning

Citrus Invitational HQ is built and pushed. **It isn't online yet**, because it needs two secrets only you can add.

## Needs Bala

1. **Put it online.** Follow [DEPLOY.md](DEPLOY.md), steps 1 to 4. You add `CONVEX_DEPLOY_KEY` and `SETUP_CODE` to GitHub, then start the Deploy workflow. Use a new, empty Convex project. If `tacit-moose-283` was made only for this app, it's fine.
2. **A choice about sign-in limits.** A stranger who floods the sign-in page can stop *new* sign-ins while it lasts. Phones and TVs already connected keep working. See "Known limits of sign-in" in [SECURITY.md](SECURITY.md).
3. **Team beta data.** Needs Mike's OK and a read-only way in. [MERGE.md](MERGE.md) is the guide for Mike.

## Or run it on your computer only

Run `bun install`, then `bun run local`, as the [README](../README.md) shows. Nothing goes online. It opens with no sign-in and a fake event in it, so skip steps 1 to 4 below and go on with the TV.

## First steps once it's online

The address is in the summary of the finished Deploy run.

1. **Owner account:** open the address with `/setup` at the end. Enter your setup code, name, email and a password. It works once.
2. **Save the key:** copy `DATA_KEY` from the Convex dashboard to your password manager. Without it, saved contact details can't be read.
3. **Second owner:** open the menu, then **Staff**, and invite someone as an organizer. Once they join, tap **Make owner** next to their name. There is no password reset.
4. **Demo:** open the menu, then **Settings**, then **Load demo event**. It works only while the event is empty.
5. **TV:** open the address with `/tv` at the end on the TV. On your phone, open the menu, then **TVs**, and type the code.
6. **QR code:** open the menu, then **Check-in QR code**. Make a code and print the poster.

## Test it with a phone and a TV

1. Load the demo and connect the TV.
2. On the phone, open **Queue** and tap **Call next match**. The TV changes within 5 seconds.
3. Tap **Undo**. The TV goes back.
4. Mark a team **Here**.
5. Turn off the TV's Wi-Fi for a minute. The board stays up and says it's out of date. Turn it on, and it catches up.
6. Scan the QR code with a phone that isn't signed in. Check in team 9992 with made-up details.
7. On **Teams**, confirm that check-in.
8. Report an issue, then mark it fixed.
9. Send an urgent announcement to the TV, then take it off.
10. Make a new QR code. The old one should stop working. Unpair the TV. It should go back to a pairing code.

Step 6 matters most. Nobody has tried a real phone camera yet.

## The 10 "done" items

Checked from a fresh copy of commit `f249f63` by an agent that didn't build the app. Install, lint, type check, 648 tests and build all passed. Only documents have changed since. **All 10 items passed, but not all were checked independently.** The live checks for item 6 and the volunteer part of item 7 were run later, after you approved them, by the same Claude session that built the app. The independent agent tried to repeat them, but the permission system refused. For those parts it confirmed only the automated tests.

| # | Item | Result | Proof |
|---|---|---|---|
| 1 | The TV changes within 5 seconds | Passed | 6 calls to two TVs, slowest 2.9 seconds |
| 2 | The TV recovers by itself | Passed | Real 605-second outage: caught up within 4.2 seconds. 25-second server stop: within 10 seconds |
| 3 | Old browsers, and readable at both sizes | Passed | `tests/unit/tv-build.test.ts`, [1080p](screenshots/tv-board.png), [720p](screenshots/tv-board-720p.png) |
| 4 | Check-in from the QR code, no account | Passed | Link read from the QR picture by software, team 9992 checked in |
| 5 | Two taps at once move one match | Passed | 6 of 6 rounds, taps 0.5 to 3.2 ms apart |
| 6 | Old QR code, unpaired TV and removed person stop at once | Passed | Live: a removed person's open page signed out in 0.1 seconds, and their saved sign-in was refused. The old QR code was refused, even on a form already open. The server refused the unpaired TV in 0.1 seconds, and its screen left the board in 0.9 |
| 7 | No contact details leak | Passed | 75 public answers and 26 TV replies searched. Then 105 of the app's 107 public functions were called as both kinds of volunteer, and no contact detail came back. The other two only sign out or change a password |
| 8 | Registration, schedule, issues, announcements, volunteers | Passed | Part of item 9's run |
| 9 | A full pretend event day | Passed | 28 of 28 steps at phone width and again at laptop width, no page errors |
| 10 | Fresh copy passes, merge guide written | Passed | The agent followed [MERGE.md](MERGE.md) in a made-up app. It found three small gaps, now filled |

## AI help (optional, off)

It can put schedule fixes in order, draft emails to copy, and summarize the day. It needs a paid key, so it's off and hidden. It was tested with a stand-in, never with the real service. To turn it on, see [DEPLOY.md](DEPLOY.md).

## Screenshots

| TV | Queue | Check-in | Today |
|---|---|---|---|
| ![TV board](screenshots/tv-board.png) | ![Queue](screenshots/phone-queue.png) | ![Check-in form](screenshots/phone-check-in-form.png) | ![Today](screenshots/phone-today.png) |

## Known problems

- At very large text on a very narrow phone, Teams, a team's page and TVs scroll sideways.
- If the connection dies silently and nobody taps anything, a page can show an old match for about a minute before it warns you.
- Long announcements are small on the TV.
- The demo looks slightly wrong if you load it between 12:00 and 12:02 AM.
- Not tried: a real phone, a real TV, a real screen reader, or the live site.
