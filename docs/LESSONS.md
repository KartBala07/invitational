# Lessons

- The repository wasn't attached to the session, which only showed up on the first push. Rule: prove push access before planning.
- A test used a password I assumed was "common" and it wasn't. Rule: check example data against the real rule.
- Checks ran one after another and were slow. Rule: use `bun run check`, which runs them together.
- Public endpoints that throw undo their own rate-limit count. Rule: return failures.
- `convex deploy` replaces everything in its target. Rule: check whose deployment it is first.
- The team's look was in the public grove-sdk all along. Rule: look for a shared public theme before choosing colors.
- `convex env set NAME` overwrites without asking; `convex env set` with no name doesn't. Rule: use the second form.
- `convex codegen` adds a block to `CLAUDE.md` and makes `AGENTS.md`. Rule: run `git checkout CLAUDE.md` and remove `AGENTS.md` before committing.
- Base UI's Select, ScrollArea and PasswordField add `<style>` tags, which our content policy blocks. Rule: don't use them without `<CSPProvider disableStyleElements>`.
- Two local servers got the same port and one silently used the other's data. Rule: after starting a server, check that it's yours (`setup` was "closed" on a fresh copy).
- The live check called the TV route without the JSON content type that the route insists on; each part's tests passed alone. Rule: after a merge, run the real chain (deploy, upload, browser), not only tests.
- `convex env set` refuses `--prod` on a self-hosted server, and so does the static-hosting upload. Rule: leave it out locally.
- A new test passed on the old code, so it proved nothing. Rule: run each new test against the old code (a tester's checkout works) before trusting it.
- Forms that send every box undo a colleague's change. Rule: keep only what was typed, show live data in the rest, and merge on the server.
- A list that moves up puts a different button under the finger. Rule: guard taps by place and time, not by button.
- "The next match" meant "the next number". Rule: define "next" as "not played yet", and test going back as well as forward.
