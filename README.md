# Citrus Invitational HQ

A web app that runs a robotics invitational: team check-in, match queuing, a big-screen queue board, the day's schedule, issues, announcements and volunteers. It is a prototype and works on its own.

It uses Bun, TypeScript, React, Tailwind and Convex. Everything in this repository is public, so use made-up people only and never commit a secret.

## Try the demo

**https://kartbala07.github.io/invitational/** opens with a fake event, no sign-in and nothing to install. The app's real backend code runs inside your browser, so nothing is saved online and every browser has its own event. Other tabs of the same browser share it: open `/tv` in a second tab to try the TV. **Start over** makes a new event, and so does a new day.

It can't link two devices, so a phone that scans the QR code opens its own empty demo. `demo/` holds it, `bun run demo` builds it, and the Demo workflow publishes it.

## Run it on your computer

You need [Bun](https://bun.sh) and Node 22 or later. There's no account and no sign-in, a fake event is already in it, and nothing goes online.

```sh
bun install
```

```sh
bun run local
```

The first start downloads Convex's local server, so it takes longer. Then it prints the address of the app and of the TV page. The app opens as a made-up owner.

- **Start over with a new fake event:** `bun run local --fresh`. The old data is set aside in a `.convex-old-` folder.
- **Try it as a volunteer:** on the Staff page, make an event code. Open `/signin` in a private window and use the code there.

Only this command skips sign-in. Any online build refuses it, because the real app holds people's contact details.

Leave the window open while you use the app, and press Ctrl+C to stop it. Your data stays in this folder, in `.convex`. If you deleted that folder, you would lose the data and its `DATA_KEY`.

Only this computer can open these addresses, so a phone or a TV can't. To try the TV page, open it in a second browser window.

### While you change the code

`bun run local` keeps the backend up to date, but it builds the pages once. To see page changes as you make them, leave it running and run this in a second terminal:

```sh
bun run dev
```

The TV page and the security headers only exist at the address `bun run local` prints.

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
| `demo/` | Runs the whole app inside one browser, for GitHub Pages. Nothing in `src/` or `convex/` depends on it |
| `tv/` | The TV page, for old browsers. Shares no code with the app |
| `scripts/deploy/` | What the deploy workflow runs |
| `tests/` | `convex` for the backend, `unit` for rules and scripts, `ui` for pages |
| `docs/` | [Plan](docs/PLAN.md), [design](docs/DESIGN.md), [security](docs/SECURITY.md), [decisions](docs/DECISIONS.md) |
