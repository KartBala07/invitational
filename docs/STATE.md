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
