/** Teams: the list, status, checklist, contacts, and CSV in and out. */
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireOrganizer, requireQueuer, type Staff } from "./access";
import { getEvent, showsFee } from "./invEvent";
import { matchesPlayed } from "./invReady";
import { cleanContact, mergeContact, readContact, replaceMainContact, saveContact, teamContacts, type Contact } from "./invLib/contacts";
import { TEAM_COLUMNS, readTeamRows, toCsv, type Problem, type TeamRow } from "./invLib/csv";
import { fail } from "./invLib/errors";
import { logHistory } from "./invLib/history";
import { teamsIn } from "./invLib/matches";
import { cleanLine, cleanTeamNumber, cleanText, cleanWhole, type Checked } from "./invLib/validate";
import { vTeamStatus } from "./schema";

export type TeamStatus = Doc<"invTeams">["status"];
type Ctx = QueryCtx | MutationCtx;
const STATUSES: TeamStatus[] = ["requested", "accepted", "waitlisted", "withdrawn"];
export const STATUS_WORD: Record<TeamStatus, string> = {
  requested: "Requested", accepted: "Accepted", waitlisted: "Waitlisted", withdrawn: "Withdrawn",
};
/** The public can add teams, so every list stops here. */
const PER_STATUS = 500;
const MAX_MATCHES = 500;
export const MAX_HEADCOUNT = 500;

export const cleanHeadcount = (n: number) => cleanWhole(n, "Number of people", 1, MAX_HEADCOUNT);
export const cleanTeamName = (s: string) => cleanLine(s, "Team name", 80);
export const cleanNeeds = (s: string) => cleanText(s, "Anything needed", 500, 0);

/** The clean value, or a message for staff. Not for public forms, which return failures. */
function must<T>(checked: Checked<T>): T {
  if (!checked.ok) fail("INVALID", checked.message);
  return checked.value;
}

export async function teamByNumber(ctx: Ctx, number: number): Promise<Doc<"invTeams"> | null> {
  return await ctx.db.query("invTeams").withIndex("by_number", (q) => q.eq("number", number)).unique();
}
async function getTeam(ctx: Ctx, id: Id<"invTeams">): Promise<Doc<"invTeams">> {
  const team = await ctx.db.get("invTeams", id);
  if (!team) fail("NOT_FOUND", "That team isn't on the list any more.");
  return team;
}
const byStatus = async (ctx: Ctx, status: TeamStatus, limit = PER_STATUS) =>
  await ctx.db.query("invTeams").withIndex("by_status", (q) => q.eq("status", status)).take(limit);

async function teamCap(ctx: Ctx): Promise<number> {
  const event = await getEvent(ctx);
  if (!event) fail("NOT_READY", "Set up the event first, in Settings.");
  return event.teamCap;
}
const overCap = (cap: number) => `That's more than the team cap of ${cap}. Waitlist the team, or raise the cap in Settings.`;

/** Refuse one more accepted team past the cap. The read makes two accepts at the same moment run one after the other. */
async function requireRoom(ctx: MutationCtx): Promise<void> {
  const cap = await teamCap(ctx);
  if ((await byStatus(ctx, "accepted", cap + 1)).length >= cap) fail("CONFLICT", overCap(cap));
}

/** For each team, the labels of its matches that haven't been played. */
async function matchesToPlay(ctx: Ctx): Promise<Map<number, string[]>> {
  const queue = await ctx.db.query("invQueue").withIndex("by_key", (q) => q.eq("key", "queue")).unique();
  const found = new Map<number, string[]>();
  if (queue?.finished) return found;
  const from = queue?.onField || queue?.queuing || 1;
  const played = (order: number) => (queue?.played ? queue.played.includes(order) : order < from); // an old queue has no list
  for (const m of await ctx.db.query("invMatches").withIndex("by_order").take(MAX_MATCHES)) {
    // A skipped match can still be brought back.
    if (played(m.order) && !m.skipped) continue;
    for (const n of teamsIn(m)) found.set(n, [...(found.get(n) ?? []), m.label]);
  }
  return found;
}

// ---------- Lists ----------

const byTeamNumber = (a: { number: number }, b: { number: number }) => a.number - b.number;
const vCheckIn = v.union(v.literal("none"), v.literal("phone"), v.literal("confirmed"));

/** Organizers: every team. `more` means a status has over 500 teams and the rest aren't shown. */
export const list = query({
  args: {},
  returns: v.object({
    teamCap: v.number(), more: v.boolean(), /** Show the fee. */ teamsPayFee: v.boolean(),
    teams: v.array(v.object({
      id: v.id("invTeams"), number: v.number(), name: v.string(), status: vTeamStatus, headcount: v.union(v.number(), v.null()),
      pit: v.union(v.string(), v.null()), feeReceived: v.boolean(), formsReceived: v.boolean(), checkIn: vCheckIn, checkedOut: v.boolean(), played: v.number(),
    })),
  }),
  handler: async (ctx) => {
    await requireOrganizer(ctx);
    const groups = await Promise.all(STATUSES.map((s) => byStatus(ctx, s, PER_STATUS + 1)));
    const played = await matchesPlayed(ctx);
    const event = await getEvent(ctx);
    return {
      teamCap: event?.teamCap ?? 0, teamsPayFee: await showsFee(ctx, event),
      more: groups.some((g) => g.length > PER_STATUS),
      teams: groups.flatMap((g) => g.slice(0, PER_STATUS)).map((t) => ({
        id: t._id, number: t.number, name: t.name, status: t.status, headcount: t.headcount ?? null, pit: t.pit ?? null,
        feeReceived: t.feeReceived, formsReceived: t.formsReceived, checkIn: t.checkIn, checkedOut: t.checkedOutAt !== undefined, played: played.get(t.number) ?? 0,
      })).sort(byTeamNumber),
    };
  },
});

/** Any staff: accepted teams, read only. No contacts, notes, fee or forms. */
export const staffList = query({
  args: {},
  returns: v.array(v.object({
    number: v.number(), name: v.string(), headcount: v.union(v.number(), v.null()), pit: v.union(v.string(), v.null()), checkIn: vCheckIn, checkedOut: v.boolean(), played: v.number(),
  })),
  handler: async (ctx) => {
    await requireQueuer(ctx);
    const played = await matchesPlayed(ctx);
    return (await byStatus(ctx, "accepted")).map((t) => ({
      number: t.number, name: t.name, headcount: t.headcount ?? null, pit: t.pit ?? null, checkIn: t.checkIn, checkedOut: t.checkedOutAt !== undefined, played: played.get(t.number) ?? 0,
    })).sort(byTeamNumber);
  },
});

const vMaybe = v.union(v.string(), v.null());

/** Organizers: one team with its notes and contacts. */
export const get = query({
  args: { number: v.number() },
  returns: v.union(v.null(), v.object({
    id: v.id("invTeams"), number: v.number(), name: v.string(), status: vTeamStatus, requestedAt: v.number(),
    headcount: v.union(v.number(), v.null()), needs: v.string(), notes: v.string(), pit: v.string(),
    feeReceived: v.boolean(), formsReceived: v.boolean(), checkIn: vCheckIn, checkedInAt: v.union(v.number(), v.null()), checkedOut: v.boolean(), teamsPayFee: v.boolean(),
    contacts: v.array(v.object({
      id: v.id("invContacts"), name: vMaybe, email: vMaybe, phone: vMaybe, readable: v.boolean(), fromCheckIn: v.boolean(),
    })),
  })),
  handler: async (ctx, { number }) => {
    await requireOrganizer(ctx);
    const t = await teamByNumber(ctx, number);
    if (!t) return null;
    const contacts = await Promise.all((await teamContacts(ctx, t._id)).map(async (row) => {
      const c = await readContact(row);
      return {
        id: row._id, name: c.name ?? null, email: c.email ?? null, phone: c.phone ?? null, readable: c.readable,
        fromCheckIn: row.source === "checkin",
      };
    }));
    return {
      id: t._id, number: t.number, name: t.name, status: t.status, requestedAt: t.requestedAt,
      headcount: t.headcount ?? null, needs: t.needs ?? "", notes: t.notes ?? "", pit: t.pit ?? "",
      feeReceived: t.feeReceived, formsReceived: t.formsReceived, checkIn: t.checkIn, checkedInAt: t.checkedInAt ?? null, checkedOut: t.checkedOutAt !== undefined, teamsPayFee: await showsFee(ctx, await getEvent(ctx)), contacts,
    };
  },
});

// ---------- Changes ----------

const vContact = { contactName: v.string(), contactEmail: v.string(), contactPhone: v.string() };
const typedContact = (a: { contactName: string; contactEmail: string; contactPhone: string }): Contact =>
  ({ name: a.contactName, email: a.contactEmail, phone: a.contactPhone });

/** Add a team by hand. Leave all three contact fields empty to add one later. */
export const add = mutation({
  args: { number: v.number(), name: v.string(), status: vTeamStatus, headcount: v.union(v.number(), v.null()), ...vContact },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const number = must(cleanTeamNumber(args.number));
    const name = must(cleanTeamName(args.name));
    const headcount = args.headcount === null ? undefined : must(cleanHeadcount(args.headcount));
    const typed = typedContact(args);
    const contact = Object.values(typed).some((s) => s.trim() !== "") ? must(cleanContact(typed, "either")) : null;
    if (await teamByNumber(ctx, number)) fail("CONFLICT", `Team ${number} is already on the list. Open it to make changes.`);
    if (args.status === "accepted") await requireRoom(ctx);
    const teamId = await ctx.db.insert("invTeams", {
      number, name, status: args.status, headcount, requestedAt: Date.now(), feeReceived: false, formsReceived: false, checkIn: "none",
    });
    if (contact) await saveContact(ctx, contact, "team", teamId);
    await logHistory(ctx, me, `Added a team as ${STATUS_WORD[args.status]}`, `Team ${number}`);
    return null;
  },
});

/** Change a team's details. Send only what changed, so two people editing don't undo each other. */
export const edit = mutation({
  args: {
    teamId: v.id("invTeams"), name: v.optional(v.string()), headcount: v.optional(v.union(v.number(), v.null())),
    needs: v.optional(v.string()), notes: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { teamId, name, headcount, needs, notes }) => {
    const me = await requireOrganizer(ctx);
    const team = await getTeam(ctx, teamId);
    await ctx.db.patch("invTeams", teamId, {
      ...(name === undefined ? {} : { name: must(cleanTeamName(name)) }),
      ...(headcount === undefined ? {} : { headcount: headcount === null ? undefined : must(cleanHeadcount(headcount)) }),
      ...(needs === undefined ? {} : { needs: must(cleanNeeds(needs)) || undefined }),
      ...(notes === undefined ? {} : { notes: must(cleanText(notes, "Notes", 2000, 0)) || undefined }),
    });
    await logHistory(ctx, me, "Edited team details", `Team ${team.number}`);
    return null;
  },
});

/** Fee, forms and pit. The app only records that a fee arrived; it never takes money. */
export const setChecklist = mutation({
  args: {
    teamId: v.id("invTeams"), feeReceived: v.optional(v.boolean()), formsReceived: v.optional(v.boolean()), pit: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { teamId, feeReceived, formsReceived, pit }) => {
    const me = await requireOrganizer(ctx);
    const team = await getTeam(ctx, teamId);
    const cleanPit = pit === undefined ? undefined : must(cleanLine(pit, "Pit", 20, 0));
    await ctx.db.patch("invTeams", teamId, {
      ...(feeReceived === undefined ? {} : { feeReceived }),
      ...(formsReceived === undefined ? {} : { formsReceived }),
      ...(cleanPit === undefined ? {} : { pit: cleanPit || undefined }),
    });
    // On an older event the fee shows because one is marked. Keep it showing after the last mark is taken back.
    const event = await getEvent(ctx);
    if (feeReceived !== undefined && event && event.teamsPayFee === undefined) await ctx.db.patch("invEvent", event._id, { teamsPayFee: true });
    const what = [
      feeReceived !== undefined && (feeReceived ? "fee received" : "fee not received"),
      formsReceived !== undefined && (formsReceived ? "forms received" : "forms not received"),
      cleanPit !== undefined && (cleanPit ? `pit ${cleanPit}` : "no pit"),
    ].filter(Boolean).join(", ");
    if (what) await logHistory(ctx, me, `Checklist: ${what}`, `Team ${team.number}`);
    return null;
  },
});

/**
 * Accept, waitlist, withdraw. Answers "inMatches" and changes nothing if the team
 * would leave a match that hasn't been played; send `evenIfInMatches` to go ahead.
 */
export const setStatus = mutation({
  args: { teamId: v.id("invTeams"), status: vTeamStatus, evenIfInMatches: v.boolean() },
  returns: v.union(v.object({ status: v.literal("done") }), v.object({ status: v.literal("inMatches"), matches: v.array(v.string()) })),
  handler: async (ctx, { teamId, status, evenIfInMatches }) => {
    const me = await requireOrganizer(ctx);
    const team = await getTeam(ctx, teamId);
    if (team.status === status) return { status: "done" as const };
    if (status === "accepted") await requireRoom(ctx);
    if (team.status === "accepted" && !evenIfInMatches) {
      const matches = (await matchesToPlay(ctx)).get(team.number);
      if (matches) return { status: "inMatches" as const, matches };
    }
    await ctx.db.patch("invTeams", teamId, { status, readyAt: undefined });
    await logHistory(ctx, me, `Changed status from ${STATUS_WORD[team.status]} to ${STATUS_WORD[status]}`, `Team ${team.number}`);
    return { status: "done" as const };
  },
});

/** Save the team's main contact in place of the old one. */
export const setContact = mutation({
  args: { teamId: v.id("invTeams"), contactName: v.optional(v.string()), contactEmail: v.optional(v.string()), contactPhone: v.optional(v.string()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const team = await getTeam(ctx, args.teamId);
    const [main] = await teamContacts(ctx, team._id);
    await replaceMainContact(ctx, team._id, must(await mergeContact(main, args)), "team");
    await logHistory(ctx, me, "Changed the team's contact", `Team ${team.number}`);
    return null;
  },
});

export const deleteContact = mutation({
  args: { contactId: v.id("invContacts") },
  returns: v.null(),
  handler: async (ctx, { contactId }) => {
    const me = await requireOrganizer(ctx);
    const contact = await ctx.db.get("invContacts", contactId);
    const team = contact?.teamId && (await ctx.db.get("invTeams", contact.teamId));
    if (!contact || !team) return null;
    await ctx.db.delete("invContacts", contactId);
    await logHistory(ctx, me, "Deleted a team contact", `Team ${team.number}`);
    return null;
  },
});

// ---------- CSV ----------

const yesNo = (b: boolean) => (b ? "Yes" : "No");
const CHECK_IN_WORD = { none: "No", phone: "By phone", confirmed: "Yes" };

/** A mutation, not a query, because taking contact details out of the app is logged. */
export const exportCsv = mutation({
  args: {},
  returns: v.object({ csv: v.string(), count: v.number(), more: v.boolean() }),
  handler: async (ctx) => {
    const me = await requireOrganizer(ctx);
    const groups = await Promise.all(STATUSES.map((s) => byStatus(ctx, s, PER_STATUS + 1)));
    const teams = groups.flatMap((g) => g.slice(0, PER_STATUS)).sort(byTeamNumber);
    const rows: string[][] = [[...TEAM_COLUMNS]];
    for (const t of teams) {
      const [main] = await teamContacts(ctx, t._id);
      const contact: Contact = main ? await readContact(main) : {};
      rows.push([
        String(t.number), t.name, STATUS_WORD[t.status], t.headcount === undefined ? "" : String(t.headcount),
        contact.name ?? "", contact.email ?? "", contact.phone ?? "", t.needs ?? "", yesNo(t.feeReceived), yesNo(t.formsReceived),
        t.pit ?? "", t.notes ?? "", CHECK_IN_WORD[t.checkIn],
      ]);
    }
    await logHistory(ctx, me, `Exported ${teams.length} teams with their contacts`);
    return { csv: toCsv(rows), count: teams.length, more: groups.some((g) => g.length > PER_STATUS) };
  },
});

type Planned = {
  line: number; number: number; name: string; kind: "add" | "change" | "same"; changes: string[];
  team: Doc<"invTeams"> | null; row: TeamRow; contact: Contact | null;
};
type Plan = { rows: Planned[]; problems: Problem[]; ignored: string[] };

/** Work out what an import would do, without doing it. Blank cells never erase anything. */
async function planImport(ctx: Ctx, csv: string): Promise<Plan> {
  const { rows, problems, ignored } = readTeamRows(csv, MAX_HEADCOUNT);
  const cap = await teamCap(ctx);
  const toPlay = await matchesToPlay(ctx);
  let accepted = (await byStatus(ctx, "accepted", 2 * PER_STATUS)).length;
  const joining: Planned[] = [];
  const planned: Planned[] = [];
  for (const row of rows) {
    const team = await teamByNumber(ctx, row.number);
    const changes: string[] = [];
    const note = (label: string, before: string | undefined, after: string | undefined) => {
      if (after !== undefined && after !== (before ?? "")) changes.push(before ? `${label}: ${before} → ${after}` : `${label}: ${after}`);
    };
    const yes = (b: boolean | undefined) => (b === undefined ? undefined : yesNo(b));
    if (!team && !row.name) problems.push({ line: row.line, message: `Team ${row.number} is new, so it needs a team name.` });
    if (team) note("Name", team.name, row.name);
    const status = row.status ?? team?.status ?? "requested";
    note("Status", team ? STATUS_WORD[team.status] : undefined, STATUS_WORD[status]);
    note("Headcount", team?.headcount?.toString(), row.headcount?.toString());
    note("Needs", team?.needs, row.needs);
    note("Notes", team?.notes, row.notes);
    note("Pit", team?.pit, row.pit);
    note("Fee received", yesNo(team?.feeReceived ?? false), yes(row.feeReceived));
    note("Forms received", yesNo(team?.formsReceived ?? false), yes(row.formsReceived));

    let contact: Contact | null = null;
    if (row.contactName || row.contactEmail || row.contactPhone) {
      const [main] = team ? await teamContacts(ctx, team._id) : [];
      const { readable, ...saved } = main ? await readContact(main) : { readable: true };
      const old: Contact = saved;
      const merged = cleanContact({
        name: row.contactName ?? old.name, email: row.contactEmail ?? old.email, phone: row.contactPhone ?? old.phone,
      }, "either");
      if (!readable) problems.push({ line: row.line, message: "The saved contact can't be read, so the file can't change it. Leave the contact cells blank." });
      else if (!merged.ok) problems.push({ line: row.line, message: merged.message });
      else {
        const before = changes.length;
        note("Contact name", old.name, merged.value.name);
        note("Contact email", old.email, merged.value.email);
        note("Contact phone", old.phone, merged.value.phone);
        if (changes.length > before) contact = merged.value;
      }
    }

    const plan: Planned = {
      line: row.line, number: row.number, name: row.name ?? team?.name ?? "", kind: !team ? "add" : changes.length ? "change" : "same",
      changes, team, row: { ...row, status }, contact,
    };
    planned.push(plan);
    const was = team?.status === "accepted";
    if (!was && status === "accepted") { accepted++; joining.push(plan); }
    if (was && status !== "accepted") {
      accepted--;
      const matches = toPlay.get(row.number);
      if (matches) changes.push(`Still in matches that haven't been played: ${matches.join(", ")}`);
    }
  }
  // Blame the last teams that don't fit, so the file can be fixed from the bottom.
  const extra = Math.min(Math.max(accepted - cap, 0), joining.length);
  for (const p of joining.slice(joining.length - extra)) problems.push({ line: p.line, message: `Accepting Team ${p.number} goes past the team cap of ${cap}.` });
  problems.sort((a, b) => a.line - b.line);
  return { rows: planned, problems, ignored };
}

/** Changes if the file, or anything saved that it touches, changes. */
async function fingerprint(plan: Plan): Promise<string> {
  const data = new TextEncoder().encode(JSON.stringify(plan.rows.map((r) => [r.number, r.name, r.kind, r.changes])));
  return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", data)), (b) => b.toString(16).padStart(2, "0")).join("");
}

const vProblems = v.array(v.object({ line: v.number(), message: v.string() }));

/** Show what a file would add and change. Nothing is saved. */
export const importPreview = query({
  args: { csv: v.string() },
  returns: v.object({
    problems: vProblems, ignored: v.array(v.string()), check: v.string(),
    rows: v.array(v.object({
      line: v.number(), number: v.number(), name: v.string(), changes: v.array(v.string()),
      kind: v.union(v.literal("add"), v.literal("change"), v.literal("same")),
    })),
  }),
  handler: async (ctx, { csv }) => {
    await requireOrganizer(ctx);
    const plan = await planImport(ctx, csv);
    return {
      problems: plan.problems, ignored: plan.ignored, check: await fingerprint(plan),
      rows: plan.rows.map(({ line, number, name, kind, changes }) => ({ line, number, name, kind, changes })),
    };
  },
});

async function applyRow(ctx: MutationCtx, me: Staff, p: Planned): Promise<void> {
  const { name, status, headcount, needs, notes, pit, feeReceived, formsReceived } = p.row;
  let teamId = p.team?._id;
  if (teamId) {
    const given = { name, status, headcount, needs, notes, pit, feeReceived, formsReceived };
    await ctx.db.patch("invTeams", teamId, Object.fromEntries(Object.entries(given).filter(([, value]) => value !== undefined)));
    if (status !== undefined && status !== "accepted") await ctx.db.patch("invTeams", teamId, { readyAt: undefined });
  } else {
    teamId = await ctx.db.insert("invTeams", {
      number: p.number, name: p.name, status: status ?? "requested", requestedAt: Date.now(), headcount, needs, notes, pit,
      feeReceived: feeReceived ?? false, formsReceived: formsReceived ?? false, checkIn: "none",
    });
  }
  if (p.contact) await replaceMainContact(ctx, teamId, p.contact, "import");
  await logHistory(ctx, me, p.team ? "Changed by import" : "Added by import", `Team ${p.number}`);
}

/** Save a previewed file. `check` is from the preview: if anything moved since, nothing is saved. */
export const importTeams = mutation({
  args: { csv: v.string(), check: v.string() },
  returns: v.object({ added: v.number(), changed: v.number() }),
  handler: async (ctx, { csv, check }) => {
    const me = await requireOrganizer(ctx);
    const plan = await planImport(ctx, csv);
    const first = plan.problems[0];
    if (first) fail("INVALID", `Nothing was imported. Line ${first.line}: ${first.message}`);
    if ((await fingerprint(plan)) !== check) fail("CONFLICT", "A team changed since you looked. Nothing was imported. Check the file again.");
    const work = plan.rows.filter((r) => r.kind !== "same");
    for (const p of work) await applyRow(ctx, me, p);
    const added = work.filter((r) => r.kind === "add").length;
    return { added, changed: work.length - added };
  },
});
