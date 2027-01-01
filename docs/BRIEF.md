# Brief for every builder

You build one part of Citrus Invitational HQ. Read `docs/PLAN.md`, `docs/DESIGN.md`, `docs/SECURITY.md` and `docs/LESSONS.md` first, then your part. Nobody can answer questions: pick the safest sensible option and report it.

## Hard limits

1. Work only in your worktree. Don't read, copy or clone any `frc1678` repository or system (only the public `grove-sdk` docs are allowed). Write everything fresh.
2. No Grove, no Slack, no developer accounts.
3. This repository is public: anyone can read what you commit. Never change its visibility or collaborators. Don't push. Commit to your branch only.
4. Made-up people only: 555-01xx phones, `example.com` emails, teams 9980 to 9999, made-up team names.
5. Never print, commit or log a secret.
6. If a tool call is refused, don't work around it. Report it.
7. Never weaken, skip or delete a test, or loosen a security check, to get a pass.
8. Spend nothing.

## How to work

- First run `git log --oneline -2` and confirm the foundation commit is there. `bun install` is done.
- Edit only the files your part owns. Only the lead edits `convex/schema.ts`, `convex/access.ts`, `convex/auth.ts`, `convex/http.ts`, `convex/crons.ts`, `convex/_generated`, `package.json`, `routes.tsx`, `StaffLayout.tsx`, `src/features/invitational/shared/`, `src/components/ui/` and `.github/`, unless your part says otherwise. If you need a change there, describe the exact change in your report and work around it locally without editing.
- Don't start servers. Test with `convex-test`, using `tests/convex/setup.ts` (`setupWithEvent`, `staff(t, role)`). React pages: test with Testing Library only where there is real logic.
- While working, run only your own tests: `bunx vitest run tests/convex/yours.test.ts`. Run `bun run check` once before finishing. The machine has 4 cores shared with five other builders and a compiler.
- Reuse what exists: `shared/ui.tsx`, `useAct`, `useUrlToken`, `shared/time.ts`, `invLib/validate.ts`, `limits.ts`, `tokens.ts`, `fieldCrypto.ts`, `history.ts`. Don't add packages.
- New backend files need a line in `convex/_generated/api.d.ts`, which only the lead edits: keep to the files named in your part (the modules already exist as stubs).

## Code rules

- Every function: `args` and `returns` validators, the right `require…` first, named fields returned, no whole rows.
- Public mutations return failures, never throw (throwing undoes the rate limit). Staff functions use `fail()`.
- Clean every string and number with `invLib/validate.ts`. Use indexes. Bound every `.collect()` with something that can't grow without limit, or use `.take(n)`.
- Pure rules go in `convex/invLib/` with no database or clock access, and get unit tests.
- Dates: event local time through `invLib/time.ts` and `shared/time.ts`. Never the phone's zone.
- Strict TypeScript, no `any`. Small, direct code. Comments say why, not what.

## Pages and words

Phone first at 375 px, and good at 1280 px. Plain rows with thin lines, no cards in cards, no gradients, no decoration. Tap targets at least 44 px. Status in words. Color only when someone must act. Every list needs an empty state that says what to do. Every action shows busy and error states. Labels on all inputs. Long names must wrap.

Write in plain language: short sentences, name the action on the button ("Check in", not "Submit"), and say how to fix an error. No jargon. Never blame the person.

## Report (your final message, under 350 words)

What works, files changed, tests added (count, and what they prove), the last lines of `bun run check`, changes you need the lead to make (exact), choices you made, anything unfinished, and lessons for other builders. Commit first, ending the message with the two attribution lines from `git log -1`.
