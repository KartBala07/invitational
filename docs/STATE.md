# State

What is true now. How things work is in DESIGN.md, and why in DECISIONS.md.

- **The app is built and works** on a local copy (`bun run local`) and in the public demo. The demo is rebuilt whenever `main` changes.
- **It isn't online with a real database.** Bala doesn't want that yet.
- **Branch `real-event`** makes the app fit how the Citrus Invitational really runs: a practice day. Matches can have empty places, staff keep a ready list and make the next match from it, teams choose a pit at check-in and check out, and visitors can see the day. It is not merged or pushed until Bala says so.

## Checked on `real-event`

On January 2, 2027, with made-up data, in Chrome on Linux:

- A whole practice day on a local backend, 31 of 31 steps at 375 and at 1280 wide, with a TV page open beside it.
- Two tabs making a match from the same ready teams made one match. Two calls at the same moment moved one match.
- Data made by the version before (`a0968d0`): teams, full matches, the queue, Undo and a paired TV all kept working.
- Each new function called signed out, as a volunteer and as an organizer.
- The built demo at both widths.

Not checked: Safari, Firefox, real phones and TVs, Mac and Windows, and Convex's own server download, because GitHub's release files are blocked in the cloud session.

## Needs Bala

- Going online: a yes, the GitHub secrets `CONVEX_DEPLOY_KEY` and `SETUP_CODE`, and confirmation that the Convex project `tacit-moose-283` is only for this app. Don't deploy to it before that.
- The sign-in limit choice in SECURITY.md.
- Team beta data: Mike's OK and a read-only way in.
- The event's real date and place, the official green, and the logo as an SVG.

## Next

Nothing is open on the branch. New ideas are in IDEAS.md.
