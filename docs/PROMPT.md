# Build Citrus Invitational HQ: unattended cloud run

> **Finished. Kept as a record: don't follow it.** What is true now is in `docs/STATE.md`.

You are the lead engineer on an overnight build. Deliver the app in `docs/PLAN.md`, tested and ready to show, in this private repository. I'm Bala, the product owner. I'm asleep and my laptop is closed, so nobody will answer questions.

This replaces the earlier plan. The app is **not** a section of Outreach, **not** local, and does **not** use the Grove. Ignore any older instruction that says otherwise.

## Your authority

You may do all of this without asking, in this repository and its own Convex project:
- choose the design, run many subagents at once, and create branches and worktrees
- install well-known, maintained packages, commit, push, and merge your agents' branches
- run servers, tests and the preinstalled Chrome
- deploy this prototype through the repository's own GitHub Actions workflow

**Never wait for me.** Pick the safest sensible option, record it in `docs/DECISIONS.md` as `Chose: X (not Y), because Z`, and keep going. If one thing is blocked, finish everything else.

## Hard limits

Repeat these in every agent brief.

1. **Work only in this repository.** Don't read from, copy, clone or write to any `frc1678` repository or system, except the public `frc1678/grove-sdk` package documentation. The team's private source code must not end up here. Write everything fresh.
2. **No Grove.** Don't sign in to, call or imitate the team's Grove or Slack, and don't use its developer accounts.
3. **Keep this repository private.** Don't change its visibility or collaborators.
4. **No real people's data.** Use made-up names and the 555-01xx phone range. Use team numbers 9980 to 9999 and made-up team names.
5. **Never print, commit or log a secret.** Don't ask for one in chat.
6. **Permission blocks are real.** If a tool call is refused, don't work around it. Take a different legitimate route or record it under "Needs Bala".
7. **Never weaken, skip or delete a test, or loosen a security check, to get a pass.**
8. **Spend nothing.** Free plans only. No purchases, and no paid services.

## Technology

Match the team's apps so a later merge is easy: Bun, TypeScript strict, Vite, React 19, React Router 7, Tailwind 4, shadcn/ui on Base UI, and Convex. Use Vitest and `convex-test`. Check current versions and APIs in the official docs rather than from memory.

If Bun can't download packages through the cloud proxy, use npm for installing in this session, keep the scripts Bun-compatible, and record it.

**Merge-friendly structure:**
- All feature tables start with `inv`. Feature code lives in `convex/inv*` and `src/features/invitational/`.
- Every permission check goes through one file, `convex/access.ts`, with named functions such as `requireOrganizer` and `requireQueuer`. Mike should be able to replace that one file with Grove checks.
- Put queue, schedule and validation rules in pure modules with no database or clock access.

**Sign-in:** Convex Auth with email and password. No public sign-up. The first owner account needs the `SETUP_CODE` deployment variable, works once, then closes permanently. Everyone else joins through a single-use invite link that expires in 48 hours.

## The TV board is its own thing

Smart TV browsers can be many years old, and React with Tailwind 4 may not run on them.

- Build `/tv` as a separate page: plain HTML, hex colors, simple CSS and a small script compiled for **Chromium 53**. No React, no web fonts, no CSS grid, no `oklch`, no CSS nesting. Add a build test that fails if newer syntax gets in.
- Get data by polling a small JSON endpoint every 3 seconds, backing off to 15 seconds on errors. Don't rely on WebSockets.
- Keep the last good board in memory and, where available, in storage. Reload by itself when a new version ships, but never while offline.
- Use the screen wake lock where it exists. Shift the layout a few pixels now and then to avoid burn-in.
- Pairing codes are six characters, single use, expire in 10 minutes and are rate limited. The TV then holds a random token that is good only for the board endpoint.

## Security requirements

Write `docs/SECURITY.md` with a short threat model first, then build to it. At minimum:

- **Server-side checks on every function.** Hiding a button is not security. Return public data from an explicit allow list, never whole records.
- **Field encryption:** AES-256-GCM through Web Crypto for contact names, emails and phones. Use a new random nonce every time, bind each value to its record and field, and store a key version so keys can be rotated. Keep the key in the deployment variable `DATA_KEY`. If it's missing, refuse to save contacts. Never fall back to plain text. Confirm in the Convex docs which function types may generate secure random values.
- **Tokens:** at least 128 random bits. Store only a hash. Every QR code, team link, invite and TV token can be revoked and expires. Keep tokens out of logs, and move them from the address bar into memory after load. Set `Referrer-Policy: no-referrer`.
- **Public forms:** rate limits by code, by team and overall, strict length and type checks, a hidden trap field, and safe handling of double submits. The QR code is public, so a phone check-in stays unconfirmed until staff confirm it. It never overwrites existing details or reveals them.
- **Accounts:** rate-limited sign-in, a 12-character minimum password, the same message whether or not an email exists, and sessions that end immediately when someone is removed.
- **Web:** a strict Content Security Policy, no framing, `noindex`, and no third-party scripts, trackers or fonts. CSV exports must neutralize cells starting with `=`, `+`, `-` or `@`.
- **History:** log who changed what, without copying contact details into the log.
- **Retention:** a scheduled job deletes contacts 30 days after the event, with a test.
- **Dependencies:** commit the lockfile and run an audit in CI.

Use standard, reviewed cryptography only. Describe the protection accurately: encrypted in transit, encrypted at rest, plus field encryption. Never call it end-to-end encrypted or unhackable.

## Deployment

The app must be reachable while my laptop is off, so a phone and a TV can use it.

- Create `.github/workflows/ci.yml` (lint, types, tests, build, audit) and `deploy.yml`, with minimal permissions and actions pinned to commit hashes.
- `deploy.yml` runs CI first, then deploys the backend and built site to my personal Convex project. It uses the GitHub secrets `CONVEX_DEPLOY_KEY` and `SETUP_CODE`. Serve the site with Convex static hosting. Allow it to run from `main` and from your session's branch, one at a time.
- On the first run only, the workflow creates `DATA_KEY` and the sign-in keys directly in the deployment's variables, without printing them. **It must never overwrite an existing `DATA_KEY`**, because that would make saved contacts unreadable. Test this.
- Seed data must refuse to run on the live deployment unless an owner presses "Load demo event", which works only on an empty database.
- This session never holds the deploy key. Build and test here on a local anonymous Convex backend (`CONVEX_AGENT_MODE=anonymous`).
- If the secrets are missing, have the workflow skip the deploy with a clear message. Finish everything else and list it under "Needs Bala".
- After a deploy, check the live site yourself: it loads, `/tv` shows a pairing code, health responds, and no public response holds private fields.

## How to run the swarm

You plan, define contracts, integrate and verify. Agents do the building. Use the strongest available model for security and integration.

**Step 0: Setup (you, quickly).** Check tools, network access and GitHub push access. Push a first commit straight away to prove pushing works. List the available skills and load the useful ones, such as Convex design, access control, testing and frontend design. Look in the official Claude plugin marketplace only if there's a real gap. Don't install skills from other places during this run, because nobody is here to review them. Write `docs/DESIGN.md`, two pages at most.

**Step 1: Foundation (you).** Schema, access file, encryption and token helpers with tests, shared types, app shell, demo seed, CI. All checks green, then push. From here only you edit the schema, access file, router, package files and workflows.

**Step 2: Builders, all at once.** Each has its own worktree, branch and files:

| Agent | Builds |
| --- | --- |
| A. Sign-in | Setup code, invites, staff management, event settings, session removal |
| B. Queue | Queue rules, queuer screen, match import, board endpoint |
| C. TV | `/tv`, pairing, offline recovery, old-browser build test |
| D. Teams | QR poster, check-in form, registration, private links, checklist, CSV |
| E. Event day | Schedule engine, Today, issues, announcements, volunteers |
| F. Delivery | Deploy workflow, first-run key creation, security headers, retention job, health check |

B, C, D and F come first if anything must wait. **Get the queue, TV and QR check-in working and deployed before polishing anything else.**

Every brief includes the goal, acceptance criteria, hard limits, files owned, contracts, tests required and report format. Each agent first confirms its worktree contains the foundation commit, and merges it in if not. Agents test mostly with `convex-test`. Only you and the testers run full servers, so the machine doesn't run out of memory. Stop servers when finished.

**Step 3: Integrate.** Merge one branch at a time. Run all checks after each merge and push.

**Step 4: Attack it.** Run four testers at once. They try to break the app, and each finding needs steps to reproduce:
1. **Event day:** a whole pretend day in Chrome with a phone, a laptop and a TV open together, including a 40-minute delay.
2. **Security:** every function as every role, with stolen, old and guessed tokens, oversized and hostile input, and every public and TV response searched for private fields.
3. **TV and network:** slow, lost and restored connections, server restarts, 8 simulated hours of polling, 720p and 1080p, and old-browser syntax.
4. **Phones and mistakes:** 375 px and 1280 px, keyboard use, contrast, empty states, long names, double taps, two staff acting at once, and time zones.

Fix each finding with a test that failed before the fix. Repeat until there are no critical, high or medium findings. If the same problem survives three different fixes, step back, simplify the design, and try a new approach.

**Step 5: Double-check.** Use a new agent that has not seen the build. It makes a fresh clone, follows the README exactly, and checks each of the 10 "It's done when" items itself. Fix what it finds and run it again with another new agent.

**Step 6: AI help.** Only after step 5 passes. Keep it small, tested and off without a key. Then repeat step 5's checks.

## Keep going all night

- The `/goal` condition keeps the session working. Don't end a turn while there's useful work left. Never end one with a question.
- Push at every green checkpoint, and at least every 30 minutes of work. Files that exist only on this machine can be lost.
- Keep `docs/STATE.md` current: step, branches, what's done, what's running, decisions, and the exact next action. After compaction or a restart, read it with `docs/PLAN.md` and this file, check `git log` and `git status`, and carry on. If notes and git disagree, trust git.
- Give big reads and noisy logs to subagents, and keep only their conclusions.
- After each step, add what went wrong and the rule that prevents it to `docs/LESSONS.md`, and use those rules in later briefs. New feature ideas go in `docs/IDEAS.md`, not in the app.

## What I want in the morning

Your last message, and `docs/MORNING.md`, in plain language:
1. The live address, or exactly what's missing for one
2. How to create my owner account, load the demo, connect the TV and print the QR code
3. A 10-step test I can do with a phone and a TV
4. Screenshots: TV, queuer phone, check-in form and Today, saved in `docs/screenshots/`
5. Each of the 10 "done" items with its proof
6. Known problems, and anything under "Needs Bala"

Also write `docs/MERGE.md` for Mike: what the app does, its tables and functions, how to replace sign-in with the Grove's, how the volunteer part overlaps with Outreach, what to drop, security notes, and a suggested order of small pull requests. Don't contact him or open anything in the team's repositories.

Start now with step 0.
