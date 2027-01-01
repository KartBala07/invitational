# Lessons

- The repository wasn't attached to the session, which only showed up on the first push. Rule: prove push access before planning.
- A test used a password I assumed was "common" and it wasn't. Rule: check example data against the real rule.
- Checks ran one after another and were slow. Rule: use `bun run check`, which runs them together.
- Public endpoints that throw undo their own rate-limit count. Rule: return failures.
- `convex deploy` replaces everything in its target. Rule: check whose deployment it is first.
- The team's look was in the public grove-sdk all along. Rule: look for a shared public theme before choosing colors.
