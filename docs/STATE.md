# State

- Step: 2 (builders). Foundation is done and green.
- Pushing: BLOCKED. `KartBala07/invitational-hq` isn't reachable. Retry `add_repo` with push access, then `git push -u origin main`.
- Local Convex backend: building from source in `/home/user/get-convex/convex-backend` (`target/release/convex-local-backend`).
- Worktrees: `/home/user/wt/{a,b,c,d,e,f}`, branches `build/a` to `build/f`.
- Next: merge B, C, D, F, E, A in that order, running `bun run check` after each.
