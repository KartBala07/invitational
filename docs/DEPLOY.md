# Put the app online

You do this once. After that, every push to `main` updates the live app by itself.

You need a free [Convex](https://dashboard.convex.dev) account and the [GitHub command line tool](https://cli.github.com), signed in with `gh auth login`.

> **Use a new, empty Convex project.** Deploying replaces every function in the project that the key belongs to. Never use a key from an existing team app, beta or not. The workflow checks this first, and stops without changing anything if it finds another app.

## 1. Make the Convex project

1. Open the Convex dashboard and switch to **your own** team, not the robotics team's.
2. Create a project. Call it `invitational-hq`.
3. Open the project's **Production** deployment, then its **Settings**.
4. Generate a **production deploy key** and copy it. It starts with `prod:`.

Treat the key like a password. Anyone who has it can change the app and read its data.

## 2. Add two secrets to GitHub

Run each line, then paste the value when it asks. Don't put the value on the command line.

```sh
gh secret set CONVEX_DEPLOY_KEY --repo KartBala07/invitational
gh secret set SETUP_CODE --repo KartBala07/invitational
```

- `CONVEX_DEPLOY_KEY` is the key from step 1.
- `SETUP_CODE` is a phrase you make up. Use 20 to 200 letters, numbers, spaces or dashes, with no quote marks. You type it once, to create your owner account. Keep a copy.

## 3. Deploy

```sh
gh workflow run Deploy --repo KartBala07/invitational --ref main
```

Or open the repository on GitHub, then **Actions**, **Deploy**, **Run workflow**.

## 4. Find the address

Open the finished run under **Actions**. Its summary shows the app's address and the TV's address, with the result of each check. The address ends in `.convex.site`.

If the summary says "Not deployed: a secret is missing", add the secret it names and run the workflow again.

## 5. Create your account, and save the key

1. Open the app's address with `/setup` at the end. Do this soon.
2. Enter your setup code (the `SETUP_CODE` phrase), name, email and a password. This works once, then closes for good.
3. In the Convex dashboard, open the production deployment's **Settings**, then **Environment Variables**. Copy `DATA_KEY` into your password manager.

The first deploy made `DATA_KEY`. It locks the contact details. If it's lost, saved details can't be read by anyone.

## What each deploy does

1. Runs every check. If one fails, nothing is deployed.
2. Makes sure the Convex project is empty or already holds this app, and nothing else.
3. On the first deploy, creates `DATA_KEY` and `SETUP_CODE`. It never changes either one later.
4. Updates the backend, then the pages.
5. Opens the live site and checks it. If this step fails, the new version is already live: read the summary, fix the problem and push again.

It never loads the demo event. An owner does that in the app.

## Turn on AI help (optional, costs money)

The app is complete without this. AI help puts schedule fixes in order, drafts emails to copy, and summarizes the day. Only organizers see it.

1. Get an API key from the [Claude Console](https://platform.claude.com) and set a spending limit there.
2. In the Convex dashboard, open the production deployment's **Settings**, then **Environment Variables**.
3. Add `ANTHROPIC_API_KEY` with the key, and `AI_MODEL` with a model name from [Anthropic's model list](https://platform.claude.com/docs/en/about-claude/models/overview).

Delete either one to turn it off. The app allows about 20 requests an hour in total. It sends counts, block titles and what you type, never the contact fields. It also removes email addresses and phone numbers from that text, but not names, so don't type them.

## Change DATA_KEY safely

Do this if someone may have seen the key.

1. Make a new key: `openssl rand -base64 32`
2. In the dashboard, open `DATA_KEY`. It looks like `1:abc...=`.
3. Put the new key **in front**, with the next number and a comma: `2:newkey,1:abc...=`
4. Save. Open a team's contact details in the app to make sure they still show.
5. Save the whole new value in your password manager.

**Keep the old key in the list.** New details use the new key, but older ones and staff sign-ins still need the old one.

## If DATA_KEY is missing

The deploy stops if the app was deployed before and `DATA_KEY` is gone. Put the saved copy back in the dashboard, then run the workflow again.

Only if the app holds no contacts and no staff accounts, make a new one. From a copy of this repository, after `bun install`:

```sh
read -rs CONVEX_DEPLOY_KEY && export CONVEX_DEPLOY_KEY   # paste the deploy key, press Enter
printf '1:%s' "$(openssl rand -base64 32)" | bunx convex env set DATA_KEY
unset CONVEX_DEPLOY_KEY
```

## What is deleted, and when

Every day, at about 3 AM in California, the app deletes what it no longer needs.

| What | When |
| --- | --- |
| Team contacts, and the notes and needs typed for teams | 30 days after the event |
| Contacts added after that | The next day |
| Used, expired or turned-off invites, QR codes and team links | 30 days after they stop working |
| Staff accounts | Kept. They aren't team contacts. An owner removes them on the Staff page |
| The history of changes | Kept. It has staff names, and no team contacts |

Moving the event to a later date moves the deletion too, if it hasn't happened yet. Convex backups you make yourself aren't covered: delete those by hand.

To check, open `/api/health`. `contactsOverdue` should be `false`.

## Turn things off

| To | Do this |
| --- | --- |
| Stop deploys | `gh workflow disable Deploy --repo KartBala07/invitational` |
| Take back the deploy key | Delete it in the Convex dashboard, then `gh secret delete CONVEX_DEPLOY_KEY --repo KartBala07/invitational` |
| Take the app offline, keeping its data | Pause the production deployment in its Convex settings |
| Delete everything | Delete the project in the Convex dashboard. This can't be undone |
