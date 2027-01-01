# Citrus Invitational HQ: product plan (standalone cloud prototype)

## What it is

A standalone web app that runs the Citrus Invitational: team check-in, queuing, the big-screen queue board, the day's schedule, issues, announcements and volunteers.

It is a prototype Bala can show to Mike. It works completely on its own, with no Grove account, no Slack sign-in and no connection to any frc1678 system. It uses the same technology as the team's apps, so Mike can merge it into Outreach later if he chooses.

It does not score matches or control the field.

## Who uses it

| Person | How they get in | Can do |
| --- | --- | --- |
| Owner | Own account, created once with a setup code | Everything, including managing staff |
| Organizer | Invite link, then email and password | Run the event, see team contacts |
| Queuer or volunteer | Invite link or a per-person event code | Queue controls, issues, their shifts. No contacts |
| Visiting team | QR code or private link, no account | Check in, see and fix their own details |
| The TV | Paired once by an organizer | Show the board, and nothing else |
| The public | No sign-in | Event page and registration form |

## Must work first

### 1. Queue control (phone)
- One screen: who's on the field, who's queuing, who's next.
- **Call next match** moves everything forward one step. **Undo** reverses the last step. Skip and jump-to-match need a confirmation.
- Each of the six teams has a large **Here** button, so the queuer sees at a glance who is missing.
- Two queuers tapping at the same moment must never skip a match.

### 2. Queue board (smart TV in another building)
- Full screen, readable from across a room, with no scrolling, mouse or keyboard.
- The match being queued fills most of the screen: match number, three red teams, three blue teams.
- A thin line along the bottom lists the next matches and their teams. If they don't fit, the line switches between matches every 8 seconds. It doesn't scroll sideways.
- The match on the field shows small at the top, next to the clock and how late the day is running.
- Changes appear within 5 seconds of a queuer's tap.
- If the internet drops, it keeps the last board and says "Not updating since 1:42 PM". It reconnects by itself and never goes blank or shows an error page.
- **Pairing:** the TV opens a short address and shows a code. An organizer types that code on a phone to approve it. An organizer can unpair a TV at any time.
- It must work in older TV browsers, so it is a separate, very light page.
- It shows team numbers and names only. Never contacts, issues or volunteer names.

```
+----------------------------------------------------------------------+
| ON THE FIELD  Match 24                 18 min behind         1:42 PM |
|                                                                      |
|   NOW QUEUING                                                        |
|   MATCH 25                                                           |
|                                                                      |
|   RED     9991        9992        9993                               |
|   BLUE    9994        9995        9996                               |
|                                                                      |
|----------------------------------------------------------------------|
| NEXT  Match 26   Red 9981 9982 9983   Blue 9984 9985 9986            |
+----------------------------------------------------------------------+
```

### 3. Self check-in by QR code
- An organizer makes a QR code and prints a one-page poster with simple instructions. The same address is printed under the code.
- Any team scans it and fills in a short form on their phone: team number, number of people, one adult contact, and anything they need. No account.
- The team sees "You're checked in" and where to go. Organizers see "Checked in by phone" and confirm with one tap when they meet the team.
- An unknown team number goes to a "Needs a look" list. It doesn't silently create a team.
- If a team is already checked in, the form says so and **never shows what was entered before**.
- A new QR code turns the old one off. Codes stop working after the event.

```
+------------------------------+
| Citrus Invitational          |
| Team check-in                |
|------------------------------|
| Team number                  |
| [ 9991                     ] |
| How many people came?        |
| [ 24                       ] |
| Adult in charge today        |
| [ Name                     ] |
| [ Mobile number            ] |
| Need anything? (optional)    |
| [                          ] |
|                              |
| [        Check in          ] |
| Adults' details only, please |
+------------------------------+
```

## Then

### 4. Teams and registration
- Public registration form, then Requested, Accepted, Waitlisted or Withdrawn. Accepting past the team cap is refused.
- Checklist: fee received, forms received, pit assigned, checked in. The app never takes payments.
- Each team gets a private link to fix its own details. Organizers can import and export CSV.

### 5. Schedule and Today
- The day is a list of blocks with a planned start, length, shortest length and optional must-end time.
- Organizers press **Start** and **Done**. Later times update, and the page says "18 minutes behind" in words.
- Match list: paste or import. Check it for missing teams, duplicates and a team in both alliances before saving.
- **Today** shows what needs someone first: urgent issues, empty shifts, teams not checked in.

### 6. Issues, announcements, volunteers
- **Issues:** reported in under 15 seconds. Open, Someone's on it, or Fixed, with history.
- **Announcements:** for everyone, teams or staff. An urgent one can show on the TV for a set time.
- **Volunteers:** shifts, who's on them, and gaps. No credits or attendance, because Outreach already does that.

## Last, and only if everything above is finished

### 7. AI help
- Ranks schedule fixes the app has already calculated, drafts emails to copy, and writes a day summary.
- Off without an API key. The app is complete without it. It never receives contact details.

## Look and feel

Plain rows with thin lines, status in words, color only when someone must act, phone first, 44 px tap targets, light and dark. Citrus-orange accent. Don't copy the FIRST, VEX or Citrus Circuits logos.

## Privacy and security

- Adults' contact details only. No student names anywhere.
- All traffic uses HTTPS. The database provider encrypts stored data.
- On top of that, the app encrypts contact names, emails and phone numbers itself, so a leaked copy of the database doesn't reveal them.
- This is not end-to-end encryption: the app's server can read the details so organizers can see them. Say so plainly and don't claim otherwise.
- Contact details are deleted automatically 30 days after the event.

## Not in this version

Scoring, field control, payments, sending email or texts, judging, student details, Grove or Slack connections, and live links to The Blue Alliance or Nexus.

## It's done when

1. Tapping **Call next match** on a phone changes the TV board within 5 seconds.
2. The TV recovers by itself from a 10-minute internet loss and a server restart.
3. The TV page works in an old-browser build test and is readable at 1920x1080 and 1280x720.
4. A phone with no account scans the QR code and checks a team in.
5. Two queuers tapping at the same moment advance the queue by exactly one match.
6. A new QR code, an unpaired TV and a removed staff member all stop working immediately.
7. No public page, TV response or volunteer account can reach a contact detail.
8. Registration, schedule, issues, announcements and volunteers work end to end.
9. A full pretend event day runs start to finish with no errors, at phone and laptop widths.
10. All checks pass on a fresh clone, and the merge guide for Mike is written.

## Defaults chosen for Bala

| Question | Default |
| --- | --- |
| Date, venue, team cap | Made up, editable in settings. Cap of 36 |
| Alliances | Three red and three blue teams |
| How far ahead to queue | One match |
| Time zone | America/Los_Angeles |
| Name | Citrus Invitational HQ |
