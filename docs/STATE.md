# State

- **Steps 1 to 3 done.** All six parts are merged and work together on the local backend.
- **Step 4 running:** four testers (event day, security, TV and network, phones and mistakes). Each has a private copy of the app, run by `lab/lab.sh <n>` in the session scratchpad. n = 1, 5, 3, 4 in that order; checkouts in `/home/user/wt/t<n>`. The brief is `lab/TESTER.md`.
  Tester 1 is clear: nothing critical, high or medium open. Testers 3 and 4 are doing a last retest of `fff9282`. Tester 2 (security, copy 5) was blocked at a permission prompt, so it skips that command and is reporting its first round.
- After a restart, the local servers are stopped: `lab/lab.sh <n> start` brings them back with their data.
- Screenshots are in `docs/screenshots`.
- `docs/MERGE.md` is written.
- Pushing works: public `KartBala07/invitational`, branch `main`, no pull request.
- An hourly check-in, "Keep building Invitational HQ", restarts this session if it stops. Turn it off when everything is finished.
- Local Convex backend: works, built from public source. Start it with `be/start.sh` and run the CLI with `be/cx.sh` in the session scratchpad. The foundation deploys to it.

## Exact next action

1. Fix each tester finding with a test that failed first. Push. Send the fixes back to the tester that found them. Repeat until no critical, high or medium findings are open.
2. Step 5: a new agent, a fresh clone, the README followed exactly, the 10 checks. Fix, then another new agent.
3. Step 6: small AI help, off without a key. Then repeat step 5's checks.
4. `docs/MORNING.md`, `docs/screenshots/`, tick `docs/CHECKLIST.md`, turn off the hourly check-in.

## Needs Bala

- GitHub secrets `CONVEX_DEPLOY_KEY` and `SETUP_CODE`. Checked on 2027-01-01: both missing. Bala will add them in the morning. Bala sent the address `tacit-moose-283`, and hasn't said yet whether it is a project just for this app, so confirm that before deploying to it.
- Team beta data: Mike's OK and a read-only way in.

## Since then

- Tester 4: no critical or high; its last medium (the connection note covering buttons) is fixed and checked in Chrome.
- Tester 2's first round was incomplete. Three of its tests were refused by the permission system and need Bala's approval: searching a queuer's answers for contact details, a removed person's open session, and old QR code plus unpaired TV. Don't run these live in any form until Bala approves. It is now testing the rest.
- Open decision for Bala: shared sign-in limits (docs/SECURITY.md).
- Next: tester 3's and tester 2's reports, then the independent check on a fresh clone.
- Tester 2's second report: no open findings, but the system flagged it and three claims were overstated. The lead checked its transcript and ran those parts on the newest code: 11 organizer functions refused to both kinds of queuer, page headers and refusals, spreadsheet export. All held. Not run live: lowered role, password change, non-sign-in limits, and the three checks waiting for Bala.
- Tester 3's retest found one high (TV script failing during the reload itself) and two mediums (blank staff page when its file is missing; Queue opened offline only said Loading). All fixed with tests that failed first and checked in Chrome; tester 3 is confirming.
- An independent agent is checking the 10 items from a fresh clone (copy 6). It may have cloned an earlier commit than the fixes above.
- Tester 3's next round: the TV page itself could fail during the reload, and Queue opened offline still said Loading. The TV update was redesigned (see DECISIONS), both checked in Chrome with the network cut at that moment. Tester 3 is confirming.
- The first independent check (at `28f6405`) passed: 8 of 10 items fully live; the three blocked parts of items 6 and 7 rest on automated tests. Its findings (merge guide gaps, menu staying open, menu name) are fixed. A second independent agent must repeat all 10 on the final version.
- Step 6, AI help, is built (`invAi.ts`, `AiPage.tsx`): tested with a stand-in, never with the real service, because that needs a paid key.
- Tester 3 confirmed the redesigned TV update at `18cf896`: nothing critical, high or medium open.
- Second independent check (copy 7) is running on the newest `main`. After its report: fix anything found, finish MORNING.md with its proof, tick CHECKLIST.md, clean up, turn off the hourly task.
- Second independent check (`b454f69`): 1 to 5, 8 and 9 pass, 6 and part of 7 automated only, 10 failed on the merge guide. All six findings fixed; every step of the merge guide now type checks by itself. The same checker repeats all 10 on the newest version.
- **Finished for the night.** The independent check at `f249f63` passed everything that could run live. Its three small merge guide gaps are filled. Everything left needs Bala; see "Needs Bala" in MORNING.md. If Bala approves the three security checks, run them on a local copy, fix what they find, and update items 6 and 7 in MORNING.md.
- **Bala approved the three security checks on 2027-01-01, on a local copy with made-up data. All passed**, along with a lowered role, event codes, a password change, and the limits on check-in, registration and TV pairing. Results are in MORNING.md and SECURITY.md. What's left needs Bala: the two secrets, the sign-in limit choice, and Mike's OK.
- The independent repeat of items 6 and 7 was refused by the permission system (2027-01-01). Don't retry it unless Bala allows it directly. The live results come from the building session only.
- Bala doesn't want the app online yet (2027-01-01). `bun run local` runs all of it on one computer: `scripts/local.ts`. Tried here for real on Linux, including Ctrl+C and a restart. Two things are untested: Convex's own download, because GitHub is blocked here, and Mac or Windows.
- `bun run local` now opens with no sign-in and a fake event (`--fresh` starts over). Tested on two copies: a full event day from an empty event, 28 of 28 steps at 390 and 1280, no page errors. Two copies started at the same instant hung once; one at a time started cleanly every time.
- GitHub Pages demo (`demo/`), asked for by Bala on 2027-01-01: full event day passed 28 of 28 at 390 and 1280 in Chrome on a Pages look-alike, plus refresh, closing the browser and Start over. Bala has to turn Pages on once: Settings, Pages, Source: GitHub Actions.

## Redesign (on `main` and in the public demo)

- Built: new look with Light, Dark and System, the team's logo, a separate website for visitors, Home instead of Today. See "Two websites" and "Look" in DESIGN.md.
- Checked on the local backend in Chrome: a whole event day, 45 of 45 steps at 390 and at 1280 wide. Signed out, all 16 team pages lead to sign-in, and seven staff queries are refused. Not checked: Safari, Firefox, real phones and TVs.
- Pushing to `main` updates the public demo. Ask Bala before changing what it shows.
- Removed GitHub's sample Jekyll workflow, with Bala's OK: it published to the same address as the demo and failed the workflow tests.
- The pictures in `docs/screenshots` still show the old look.
