# Security

## Threat model

**What matters:** adults' names, emails and phone numbers; staff accounts; a queue and board that people can trust on the day.

| Who | What they might try | What stops it |
| --- | --- | --- |
| Anyone with the QR code (it's public) | Flood check-ins, learn who is checked in, read or overwrite details | Limits by code, team and overall. Nothing entered is ever shown. Check-ins wait for staff |
| A bot on the registration form | Spam, hostile text | Limits, trap field, strict length and type checks. React escapes text. CSV cells are neutralized |
| Someone with an old or stolen link | Use a used invite, an old QR code, a team link, a TV token | Hashed tokens with expiry and an off switch, checked on every use |
| Someone guessing | Passwords, pairing codes, event codes, tokens | Limits that count failures; 256-bit tokens; short codes are single-use or limited |
| A visitor on the public event page | Learn who is there, or read staff notes | One answer with named fields: the schedule's titles and times, the "Before you come" text, and on the day matches by team number. No names, pits, issues or contacts |
| A queuer or volunteer | Call organizer functions directly to read contacts | Every function checks the role on the server |
| A removed staff member | Keep using an open tab | Sessions are deleted, and the account is checked on every call |
| A person in front of the TV | Use its token elsewhere | The token opens the board only, which has team numbers and names |
| Someone with a copy of the database | Read contact details | Field encryption. The key is not in the database |
| A malicious package or script | Run in the page | Strict content policy, no third-party scripts, pinned lockfile, audit in CI |

**Not covered:** someone who controls the Convex account, the deployment variables, or an organizer's unlocked phone. They can read what an organizer can read. A determined flood can use up the free plan or fill the overall limits. People and TVs already signed in keep working, but see the sign-in limits below.

## How contact details are protected

They are encrypted in transit (HTTPS) and at rest (by Convex). The app also encrypts contact names, emails and phone numbers itself with AES-256-GCM before saving them. **This is not end-to-end encryption.** The app's server holds the key and decrypts details so organizers can see them.

- Each value has a new random 96-bit nonce and is bound to its table, record and field.
- Each value names its key version. To rotate, put a new key first in `DATA_KEY`: `2:<new>,1:<old>`. Keep the old key until nothing uses it.
- Without `DATA_KEY` the app refuses to save contacts. It never saves plain text.
- Staff display names are not encrypted, because all staff see them. Staff emails are encrypted and looked up by a keyed hash.

**Randomness.** Convex gives each mutation a new 256-bit seed from the server, and `crypto.getRandomValues` draws from a ChaCha12 generator with that seed. The docs list Web Crypto as supported in this runtime but don't say this outright, so it was checked in Convex's published source (`crates/function_runner/src/server.rs`, `crates/isolate/src/ops/crypto.rs`). Convex Auth makes its refresh tokens the same way. Queries and module scope must never make tokens.

## Known limits of sign-in

- **A stranger can block new sign-ins for everyone while they keep flooding.** Sign-in by email, event code and invite, first setup, and new TV codes each share one overall limit. It refills within minutes after the flood stops. Before the event, sign in every phone and pair every TV: open sessions and paired TVs aren't affected. Possible fix, for Bala to decide: stop counting correct event codes and invites against the shared limit. Guessing would still be impractical (59 and 256 random bits), but it does loosen a limit.
- Someone who knows a staff email can block **new** sign-ins for it by trying wrong passwords over and over. Open sessions keep working, and it clears a few minutes after they stop. Blocking by email is what stops password guessing. On the day, sign in early, or use an event code for a queuer.
- There is no password reset, because the app sends no email. An owner removes the person and invites them again. **Have two owners:** a lone owner who forgets the password can't get back in.

## What anyone can read

Schedule block names, "Before you come" and, on the day, the team numbers in matches are public on `/event`. The pages where staff type them say so. Don't put a person's name or number in them.

## AI help

Off unless `ANTHROPIC_API_KEY` and `AI_MODEL` are both set. Only organizers can use it, with a limit per person and overall. Everything sent goes through one function (`ask` in `convex/invAi.ts`): counts, block titles, and what the organizer typed, with email addresses and phone numbers removed. Names typed into a request or a block title are **not** removed. Replies are shown as plain text and change nothing. A ranking may only reorder fixes the app worked out itself.

## Checked on a running copy

On January 1, 2027, on a local copy with made-up data, by the session that built the app. An independent repeat was refused by the permission system, so nobody else has confirmed these yet:

- **Volunteers and contacts:** 105 of the 107 public functions were called as a volunteer with an email account and as one with an event code. 66 refused them, and no answer held any stored contact detail. The same search did find contacts in an organizer's answers. The two not called are signing out and changing a password.
- **Removed person, page open:** signed out in 0.1 seconds. The saved sign-in could no longer read, write or renew.
- **Organizer made a volunteer, contact on screen:** it left the page in 0.1 seconds, and reading or exporting contacts was refused.
- **Event code turned off or replaced, or its person removed:** their session and the old code both stopped.
- **New QR code:** the old one was refused when scanned again, when sent directly, and from a form already open.
- **Unpaired TV:** the server refused it in 0.1 seconds, and the screen went back to a pairing code in 0.9 seconds.
- **Password change:** other devices were signed out and the old password stopped.
- **Limits:** check-in stopped one team after 5 tries, registration after 3, and new TV codes stopped after 30. Guessing TV codes also stopped.

## The copy on your own computer

`bun run local` skips sign-in: that build contains a made-up owner's password. Anyone using that computer can open it, so keep real people's details out of it. The build stops if the backend is anywhere else, and the page ignores the password at any other address. The deploy never sets one.

## The demo on GitHub Pages

Anyone can open it. It holds only made-up people, reaches no backend, and its page rules let it talk to nothing but its own files. What someone types stays in their own browser, where its key is stored too, so nobody should enter real people. Its owner's password is public on purpose: it opens only the event in that same browser. The workflow uses no secret.
