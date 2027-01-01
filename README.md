# Citrus Invitational HQ

A web app that runs a robotics invitational: team check-in, match queuing, a big-screen queue board, the day's schedule, issues, announcements and volunteers. It is a prototype and works on its own.

It uses Bun, TypeScript, React, Tailwind and Convex. Everything in this repository is public, so use made-up people only and never commit a secret.

## Run it on your computer

You need [Bun](https://bun.sh) and Node 22 or later.

1. Get the packages:

   ```sh
   bun install
   ```

2. Start the backend and leave it running. The first time, it asks where to run: choose to run locally, without an account. It writes the address to `.env.local`.

   ```sh
   bun run dev:backend
   ```

3. In a second terminal, set the two settings the backend needs. Do this once.

   ```sh
   printf "DATA_KEY='1:%s'\nSETUP_CODE='%s'\n" "$(openssl rand -base64 32)" "a made-up phrase of 20 or more characters" | bunx convex env set
   ```

   Run this way, it never replaces a value that is already there. Keep it so: contacts can't be read without the `DATA_KEY` that saved them.

4. Start the pages, then open the address it prints:

   ```sh
   bun run dev
   ```

5. Go to `/setup` and create the owner account with your setup phrase.

The TV page and the security headers only exist in the served version. To see them, run `bun run build`, then `bunx static-hosting upload`, and open the `VITE_CONVEX_SITE_URL` address from `.env.local`, with `/tv` at the end for the TV.

## Check your work

```sh
bun run check
```

This runs the linter, type checks, tests and a build together. To run one test file: `bunx vitest run tests/convex/retention.test.ts`.

## Deploy

Every push to `main` runs the checks, then deploys. Without the two GitHub secrets it skips the deploy and says what's missing. [docs/DEPLOY.md](docs/DEPLOY.md) has every step.

## Where things are

| Path | What it holds |
| --- | --- |
| `convex/` | Backend. One `inv*.ts` file per feature, and every permission check in `access.ts` |
| `convex/invLib/` | Shared rules: encryption, tokens, limits, time, headers |
| `src/features/invitational/` | The pages, in folders by area |
| `tv/` | The TV page, for old browsers. Shares no code with the app |
| `scripts/deploy/` | What the deploy workflow runs |
| `tests/` | `convex` for the backend, `unit` for rules and scripts, `ui` for pages |
| `docs/` | [Plan](docs/PLAN.md), [design](docs/DESIGN.md), [security](docs/SECURITY.md), [decisions](docs/DECISIONS.md) |
