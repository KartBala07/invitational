# Decisions

- Chose: the public repository `KartBala07/invitational` (not a private `invitational-hq`), because Bala created it that way and asked for it. This replaces "keep this repository private" in PROMPT.md. Everything here can be read by anyone, so secrets, real contact details and team source code must never be committed.
- Chose: Convex Auth 2.1 (not version 1), because version 1's docs send new apps to version 2, and version 2 checks the session on every call, so a removed person stops at once.
- Chose: no generated sign-in keys, because Convex Auth 2 signs with the deployment's own key. Only `DATA_KEY` needs first-run creation.
- Chose: our own "staff" sign-in method through Convex Auth's `bindMethod` (not the ready-made password method), because the ready-made one has open sign-up. `bindMethod` isn't in the published types, so the package is pinned to an exact version and covered by tests. Check it when upgrading.
- Chose: three roles (not four), because the plan gives queuers and volunteers the same powers.
- Chose: 12-character event codes (about 59 random bits) for volunteers without email, limited and ending with the event, because a 128-bit code is too long to type.
- Chose: secrets in the part of a link after `#`, because browsers never send that part to a server.
- Chose: making tokens and nonces inside mutations, because Convex seeds each one securely and the save stays all-or-nothing. See SECURITY.md.
- Chose: serving the site from our own HTTP route with the static hosting component's storage (not its own route), because its route can't add security headers.
- Chose: TypeScript 6.0 (not 7.1), because typescript-eslint doesn't support 7 yet.
- Chose: React Router 7.18 (not 8), because the brief asks for version 7.
- Chose: the team apps' neutral look and Geist font (not the citrus-orange accent in PLAN.md), because Bala asked for the same UI as the other apps. The font file is served from our own site. Two colors are slightly darker than theirs, for readable contrast.
- Chose: building the local Convex backend from its public source, because this session can't download GitHub release files.
- Chose: queuing one match ahead as a fixed rule (not a setting), because the board and buttons are designed around it.
- Chose: this app gets its own Convex project (not the team's existing beta deployment), because deploying replaces every function in the target and would take the team's app down. Using team data needs a beta-only, read-only route that Mike agrees to. The deploy refuses a deployment that belongs to another app.
- Chose: one app-wide tap guard and one focus keeper (not a fix per button), because every list had the same problem.
- Chose: darker box borders and focus ring than the team's theme (not its exact values), because the theme's reach only 1.3:1 and boxes need 3:1 to be seen.
- Chose: the queue remembers played matches, worked out from the steps (not a flag on each match), so Undo can never leave it wrong.
