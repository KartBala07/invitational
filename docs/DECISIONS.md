# Decisions

- Chose: build in a local repository and keep retrying access (not pushing somewhere else), because `KartBala07/invitational-hq` could not be reached from this session and the code must stay private.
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
- Chose: system fonts, because the brief bans third-party fonts and they load instantly.
- Chose: building the local Convex backend from its public source, because this session can't download GitHub release files.
- Chose: queuing one match ahead as a fixed rule (not a setting), because the board and buttons are designed around it.
