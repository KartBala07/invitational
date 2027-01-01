# State

- **Step 2: builders.** Merged: F delivery (first-run keys and target check also proven against a real local backend). Still running: A accounts, B queue, C TV, D teams and check-in, E event day. Each works in `/home/user/wt/<letter>` on branch `build/<letter>`.
- Pushing works: public `KartBala07/invitational`, branch `main`, no pull request.
- An hourly check-in, "Keep building Invitational HQ", restarts this session if it stops. Turn it off when everything is finished.
- Local Convex backend: works, built from public source. Start it with `be/start.sh` and run the CLI with `be/cx.sh` in the session scratchpad. The foundation deploys to it.

## Exact next action

1. As each builder reports: merge `build/<letter>` into `main` (B, C, D, F, E, A order where there's a choice), make the lead changes it asks for, run `bun run check`, push.
2. After all six: enable the TV routes in `convex/http.ts` (handlers must reply with `jsonReply` from `invLib/headers.ts`), add C's pairing cleanup in `convex/crons.ts`, delete expired `invTvs` rows, show announcements on the event and team pages, regenerate `convex/_generated` with the local backend.
3. Run the app on the local backend and walk through a whole event day in Chrome.
4. Step 4: four testers. Step 5: a fresh agent repeats the 10 checks. Then `docs/MORNING.md`, `docs/MERGE.md`, screenshots. Step 6, AI help, only after that.

## Needs Bala

- GitHub secrets `CONVEX_DEPLOY_KEY` and `SETUP_CODE`. Checked on 2027-01-01: both missing. Bala will add them in the morning. Bala sent the address `tacit-moose-283`, and hasn't said yet whether it is a project just for this app, so confirm that before deploying to it.
- Team beta data: Mike's OK and a read-only way in.
