# Good morning

Citrus Invitational HQ is built and pushed. **It isn't online yet**, because it needs two secrets only you can add.

## Needs Bala

1. **Put it online.** Follow [DEPLOY.md](DEPLOY.md), steps 1 to 4. You add `CONVEX_DEPLOY_KEY` and `SETUP_CODE` to GitHub, then start the Deploy workflow. Use a new, empty Convex project. If `tacit-moose-283` was made only for this app, it's fine.
2. **Three security checks on the running app.** The permission system blocked them overnight, so nobody ran them live. Automated tests cover parts of them and pass. Say yes or no to running them on a local copy with made-up data:
   - search everything a queuer can read for contact details
   - remove a person while their page is open
   - replace the QR code and unpair a TV, then try the old ones
3. **A choice about sign-in limits.** A stranger who floods the sign-in page can stop *new* sign-ins while it lasts. Phones and TVs already connected keep working. See "Known limits of sign-in" in [SECURITY.md](SECURITY.md).
4. **Team beta data.** Needs Mike's OK and a read-only way in. [MERGE.md](MERGE.md) is the guide for Mike.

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

Steps 6 and 10 matter most. Nobody has tried a real phone camera, and the live test behind step 10 was blocked.

## Screenshots

| TV | Queue | Check-in | Today |
|---|---|---|---|
| ![TV board](screenshots/tv-board.png) | ![Queue](screenshots/phone-queue.png) | ![Check-in form](screenshots/phone-check-in-form.png) | ![Today](screenshots/phone-today.png) |

## Known problems

- At very large text on a very narrow phone, Teams, a team's page and TVs scroll sideways.
- If a phone's Wi-Fi dies silently and nobody taps anything, it can show an old match for about a minute before it warns you.
- Long announcements are small on the TV.
- The demo looks slightly wrong if you load it between 12:00 and 12:02 AM.
- The security tester's final report claimed more than it had tested, so its commands were checked and the overstated parts were run again. They passed. Still not tried on the running app: changing someone's role while they're signed in, changing a password, and the limits on check-in, registration and TV pairing. Automated tests cover some of this.
- Not tried: a real phone, a real TV, a real screen reader, or the live site.
