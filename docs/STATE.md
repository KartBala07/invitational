# State

- **Step 2: builders running.** A accounts, B queue, C TV, D teams and check-in, E event day, F delivery. Each works in `/home/user/wt/<letter>` on branch `build/<letter>`.
- Pushing works: public `KartBala07/invitational`, branch `main`, no pull request.
- An hourly check-in, "Keep building Invitational HQ", restarts this session if it stops. Turn it off when everything is finished.
- Local Convex backend: building from public source in `/home/user/get-convex/convex-backend`, output `target/release/convex-local-backend`. Needed for the browser tests in step 4.

## Exact next action

1. As each builder reports: merge `build/<letter>` into `main` (B, C, D, F, E, A order where there's a choice), make the lead changes it asks for, run `bun run check`, push.
2. After all six: enable the TV routes in `convex/http.ts`, show announcements on the event and team pages, regenerate `convex/_generated` with the local backend.
3. Run the app on the local backend and walk through a whole event day in Chrome.
4. Step 4: four testers. Step 5: a fresh agent repeats the 10 checks. Then `docs/MORNING.md`, `docs/MERGE.md`, screenshots. Step 6, AI help, only after that.

## Needs Bala

- GitHub secrets `CONVEX_DEPLOY_KEY` (a separate Convex project, not a team app's) and `SETUP_CODE`.
- Team beta data: Mike's OK and a read-only way in.
