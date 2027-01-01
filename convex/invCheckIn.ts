/** Self check-in by QR code, and the staff side of it. */
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireOrganizer, requireQueuer, type Staff } from "./access";
import { getEvent } from "./invEvent";
import { cleanContact, readContact, saveContact } from "./invLib/contacts";
import { fail } from "./invLib/errors";
import { encryptionReady } from "./invLib/fieldCrypto";
import { logHistory } from "./invLib/history";
import { limits } from "./invLib/limits";
import { HOUR } from "./invLib/time";
import { hashToken, looksLikeToken, newToken } from "./invLib/tokens";
import { cleanTeamNumber, cleanText } from "./invLib/validate";
import { cleanHeadcount, teamByNumber } from "./invTeams";
import { vTeamStatus } from "./schema";

const LIST_LIMIT = 200;
const GRACE_MS = 6 * HOUR;
const BAD_CODE = "This check-in code has stopped working. Please go to the pit desk.";
const BUSY = "Lots of teams are checking in right now. Wait a minute and try again, or go to the pit desk.";

// ---------- The code ----------

async function revokeCodes(ctx: MutationCtx): Promise<boolean> {
  // Every new code turns the others off, so a live one is always among the newest.
  const recent = await ctx.db.query("invCheckInCodes").order("desc").take(50);
  const live = recent.filter((c) => c.revokedAt === undefined);
  for (const c of live) await ctx.db.patch("invCheckInCodes", c._id, { revokedAt: Date.now() });
  return live.some((c) => c.expiresAt > Date.now());
}

/** Make a code and turn off the old one. The token is returned this once and never stored. */
export const newCode = mutation({
  args: {},
  returns: v.object({ token: v.string(), expiresAt: v.number() }),
  handler: async (ctx) => {
    const me = await requireOrganizer(ctx);
    const event = await getEvent(ctx);
    if (!event) fail("NOT_READY", "Set up the event first, in Settings.");
    const expiresAt = event.endsAt + GRACE_MS;
    if (expiresAt <= Date.now()) fail("EXPIRED", "The event is over. Change its date in Settings to make a new code.");
    await revokeCodes(ctx);
    const token = newToken();
    await ctx.db.insert("invCheckInCodes", {
      tokenHash: await hashToken("checkin", token), createdAt: Date.now(), createdBy: me._id, expiresAt,
    });
    await logHistory(ctx, me, "Made a new check-in QR code");
    return { token, expiresAt };
  },
});

export const turnOff = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const me = await requireOrganizer(ctx);
    if (await revokeCodes(ctx)) await logHistory(ctx, me, "Turned off the check-in QR code");
    return null;
  },
});

/** The live code's dates, or null if none is live. */
export const codeStatus = query({
  args: {},
  returns: v.union(v.null(), v.object({ createdAt: v.number(), expiresAt: v.number() })),
  handler: async (ctx) => {
    await requireOrganizer(ctx);
    const newest = await ctx.db.query("invCheckInCodes").order("desc").first();
    if (!newest || newest.revokedAt !== undefined || newest.expiresAt <= Date.now()) return null;
    return { createdAt: newest.createdAt, expiresAt: newest.expiresAt };
  },
});

// ---------- Public ----------

async function liveCode(ctx: QueryCtx | MutationCtx, token: string): Promise<Doc<"invCheckInCodes"> | null> {
  if (!looksLikeToken(token)) return null;
  const tokenHash = await hashToken("checkin", token);
  const code = await ctx.db.query("invCheckInCodes").withIndex("by_tokenHash", (q) => q.eq("tokenHash", tokenHash)).unique();
  return code && code.revokedAt === undefined && code.expiresAt > Date.now() ? code : null;
}

/** Public: a phone that scanned the poster asks whether its code still works. */
export const codeInfo = query({
  args: { token: v.string() },
  returns: v.object({ valid: v.boolean(), eventName: v.string() }),
  handler: async (ctx, { token }) => {
    const valid = (await liveCode(ctx, token)) !== null;
    return { valid, eventName: (await getEvent(ctx))?.name ?? "" };
  },
});

const isOpen = (c: Doc<"invCheckIns">) => c.status === "waiting" || c.status === "needsLook";
const byNumber = async (ctx: MutationCtx, teamNumber: number) =>
  await ctx.db.query("invCheckIns").withIndex("by_teamNumber", (q) => q.eq("teamNumber", teamNumber)).order("desc").take(50);

/** Public: a visiting team checks itself in with the code from the poster. Returns failures so limits still count. */
export const submit = mutation({
  args: {
    token: v.string(), submitKey: v.string(), teamNumber: v.number(), headcount: v.number(),
    contactName: v.string(), contactPhone: v.string(), needs: v.string(), website: v.string(),
  },
  returns: v.union(
    v.object({ status: v.literal("done"), arrivalInfo: v.string() }),
    v.object({ status: v.literal("already") }),
    v.object({ status: v.literal("error"), message: v.string() }),
  ),
  handler: async (ctx, args) => {
    const error = (message: string) => ({ status: "error" as const, message });
    const code = await liveCode(ctx, args.token);
    const event = await getEvent(ctx);
    if (!code || !event) {
      const { ok } = await limits.limit(ctx, "badTokenOverall");
      return error(ok ? BAD_CODE : BUSY);
    }
    const done = { status: "done" as const, arrivalInfo: event.arrivalInfo };
    if (args.website !== "") return done;

    const number = cleanTeamNumber(args.teamNumber);
    if (!number.ok) return error(number.message);
    const headcount = cleanHeadcount(args.headcount);
    if (!headcount.ok) return error(headcount.message);
    const contact = cleanContact({ name: args.contactName, phone: args.contactPhone }, "phone");
    if (!contact.ok) return error(contact.message);
    const needs = cleanText(args.needs, "What you need", 500, 0);
    if (!needs.ok) return error(needs.message);
    if (!/^[A-Za-z0-9_-]{16,64}$/.test(args.submitKey)) return error("Reload this page and try again.");

    const sent = await ctx.db.query("invCheckIns").withIndex("by_submitKey", (q) => q.eq("submitKey", args.submitKey)).first();
    if (sent) return done;
    if (!encryptionReady()) return error("Check-in by phone isn't ready yet. Please go to the pit desk.");

    const teamNumber = number.value;
    const allowed =
      (await limits.limit(ctx, "checkInPerCode", { key: code._id })).ok &&
      (await limits.limit(ctx, "checkInOverall")).ok &&
      (await limits.limit(ctx, "checkInPerTeam", { key: String(teamNumber) })).ok;
    if (!allowed) return error(BUSY);

    const team = await teamByNumber(ctx, teamNumber);
    const known = team?.status === "accepted" ? team : null;
    // A second try for an unknown number gets the same "already" as a known one.
    // Otherwise, trying twice would show which teams are registered.
    const already = known ? known.checkIn !== "none" : (await byNumber(ctx, teamNumber)).some(isOpen);
    if (already) return { status: "already" as const };

    await ctx.db.insert("invCheckIns", {
      teamNumber, teamId: known?._id, headcount: headcount.value, needs: needs.value || undefined,
      contactId: await saveContact(ctx, contact.value, "checkin"),
      status: known ? "waiting" : "needsLook", submittedAt: Date.now(), submitKey: args.submitKey,
    });
    if (known) await ctx.db.patch("invTeams", known._id, { checkIn: "phone" });
    await logHistory(ctx, "public", known ? "Checked in by phone" : "Phone check-in needs a look", `Team ${teamNumber}`);
    return done;
  },
});

// ---------- Staff ----------

const vListed = v.object({
  id: v.id("invCheckIns"), teamNumber: v.number(), teamName: v.union(v.string(), v.null()),
  teamStatus: v.union(vTeamStatus, v.null()), headcount: v.number(), needs: v.union(v.string(), v.null()), submittedAt: v.number(),
});

async function listByStatus(ctx: QueryCtx, status: "waiting" | "needsLook") {
  const rows = await ctx.db.query("invCheckIns").withIndex("by_status", (q) => q.eq("status", status)).take(LIST_LIMIT);
  return await Promise.all(rows.map(async (r) => {
    const team = await teamByNumber(ctx, r.teamNumber);
    return {
      id: r._id, teamNumber: r.teamNumber, teamName: team?.name ?? null, teamStatus: team?.status ?? null,
      headcount: r.headcount, needs: r.needs ?? null, submittedAt: r.submittedAt,
    };
  }));
}

/** Checked in by phone, waiting for staff to meet them. Oldest first. No contacts. */
export const waiting = query({
  args: {}, returns: v.array(vListed),
  handler: async (ctx) => { await requireQueuer(ctx); return await listByStatus(ctx, "waiting"); },
});

/** Check-ins whose number isn't an accepted team. Oldest first. No contacts. */
export const needsLook = query({
  args: {}, returns: v.array(vListed),
  handler: async (ctx) => { await requireQueuer(ctx); return await listByStatus(ctx, "needsLook"); },
});

/** The adult named on one check-in. Organizers only. */
export const checkInContact = query({
  args: { checkInId: v.id("invCheckIns") },
  returns: v.union(v.null(), v.object({ name: v.union(v.string(), v.null()), phone: v.union(v.string(), v.null()), readable: v.boolean() })),
  handler: async (ctx, { checkInId }) => {
    await requireOrganizer(ctx);
    const row = await ctx.db.get("invCheckIns", checkInId);
    const contact = row?.contactId && (await ctx.db.get("invContacts", row.contactId));
    if (!contact) return null;
    const { name, phone, readable } = await readContact(contact);
    return { name: name ?? null, phone: phone ?? null, readable };
  },
});

async function getCheckIn(ctx: MutationCtx, id: Id<"invCheckIns">) {
  const row = await ctx.db.get("invCheckIns", id);
  if (!row) fail("NOT_FOUND", "That check-in isn't here any more.");
  return row;
}

async function confirmRow(ctx: MutationCtx, me: Staff, row: Doc<"invCheckIns">): Promise<void> {
  const team = row.teamId && (await ctx.db.get("invTeams", row.teamId));
  if (!team) fail("NOT_FOUND", "That team isn't on the list any more.");
  if (team.status !== "accepted") fail("NOT_READY", `Team ${team.number} isn't accepted. An organizer can change that on the team's page.`);
  await ctx.db.patch("invTeams", team._id, {
    checkIn: "confirmed", checkedInAt: Date.now(), headcount: row.headcount,
    // Leaving the box empty on a phone doesn't cancel a need the team told us about earlier.
    ...(row.needs ? { needs: row.needs } : {}),
  });
  // teamContacts() puts this first only if the team has no other contact.
  if (row.contactId && (await ctx.db.get("invContacts", row.contactId))) {
    await ctx.db.patch("invContacts", row.contactId, { teamId: team._id });
  }
  await ctx.db.patch("invCheckIns", row._id, { status: "confirmed", handledBy: me._id });
  await logHistory(ctx, me, "Confirmed check-in", `Team ${team.number}`);
}

/** One tap when staff meet the team. Two staff tapping together is fine. */
export const confirm = mutation({
  args: { checkInId: v.id("invCheckIns") },
  returns: v.null(),
  handler: async (ctx, { checkInId }) => {
    const me = await requireQueuer(ctx);
    const row = await getCheckIn(ctx, checkInId);
    if (row.status === "confirmed") return null;
    if (row.status !== "waiting") fail("CONFLICT", "Someone already dealt with that check-in.");
    await confirmRow(ctx, me, row);
    return null;
  },
});

const openForTeam = async (ctx: MutationCtx, team: Doc<"invTeams">) =>
  (await byNumber(ctx, team.number)).filter((r) => r.teamId === team._id && r.status === "waiting");

/** For a team that comes to the desk without using the QR code. */
export const checkInAtDesk = mutation({
  args: { teamNumber: v.number() },
  returns: v.null(),
  handler: async (ctx, { teamNumber }) => {
    const me = await requireQueuer(ctx);
    const team = await teamByNumber(ctx, teamNumber);
    if (!team) fail("NOT_FOUND", "That team isn't on the list.");
    if (team.status !== "accepted") fail("NOT_READY", `Team ${team.number} isn't accepted. An organizer can change that on the team's page.`);
    if (team.checkIn === "confirmed") return null;
    const [fromPhone] = await openForTeam(ctx, team);
    if (fromPhone) {
      await confirmRow(ctx, me, fromPhone);
    } else {
      await ctx.db.patch("invTeams", team._id, { checkIn: "confirmed", checkedInAt: Date.now() });
      await logHistory(ctx, me, "Checked in at the desk", `Team ${team.number}`);
    }
    return null;
  },
});

/** Close a check-in. Its contact goes too, unless staff already attached it to a team. */
async function dismissRow(ctx: MutationCtx, me: Staff, row: Doc<"invCheckIns">): Promise<void> {
  const contact = row.contactId && (await ctx.db.get("invContacts", row.contactId));
  const drop = contact && contact.teamId === undefined;
  if (drop) await ctx.db.delete("invContacts", contact._id);
  await ctx.db.patch("invCheckIns", row._id, { status: "dismissed", handledBy: me._id, ...(drop ? { contactId: undefined } : {}) });
}

/** Remove a check-in that isn't real. The team can check in again. */
export const dismiss = mutation({
  args: { checkInId: v.id("invCheckIns") },
  returns: v.null(),
  handler: async (ctx, { checkInId }) => {
    const me = await requireOrganizer(ctx);
    const row = await getCheckIn(ctx, checkInId);
    if (row.status === "dismissed") return null;
    if (!isOpen(row)) fail("CONFLICT", "That check-in is already confirmed. Undo it on the team's page.");
    await dismissRow(ctx, me, row);
    const team = row.teamId && (await ctx.db.get("invTeams", row.teamId));
    if (team && team.checkIn === "phone") await ctx.db.patch("invTeams", team._id, { checkIn: "none" });
    await logHistory(ctx, me, "Dismissed a phone check-in", `Team ${row.teamNumber}`);
    return null;
  },
});

/** Give a "needs a look" check-in to the right team. It then waits for the usual one-tap confirm. */
export const attachToTeam = mutation({
  args: { checkInId: v.id("invCheckIns"), teamNumber: v.number() },
  returns: v.null(),
  handler: async (ctx, { checkInId, teamNumber }) => {
    const me = await requireOrganizer(ctx);
    const row = await getCheckIn(ctx, checkInId);
    if (row.status !== "needsLook") fail("CONFLICT", "Someone already dealt with that check-in.");
    const team = await teamByNumber(ctx, teamNumber);
    if (!team) fail("NOT_FOUND", "That team isn't on the list. Add it on the Teams page first.");
    if (team.status !== "accepted") fail("NOT_READY", `Accept Team ${team.number} first, on its page.`);
    if (team.checkIn !== "none") fail("CONFLICT", `Team ${team.number} is already checked in. Dismiss this one if it's a repeat.`);
    await ctx.db.patch("invCheckIns", row._id, { status: "waiting", teamId: team._id, teamNumber: team.number, handledBy: me._id });
    await ctx.db.patch("invTeams", team._id, { checkIn: "phone" });
    await logHistory(ctx, me, `Matched a check-in sent as ${row.teamNumber}`, `Team ${team.number}`);
    return null;
  },
});

/** Put a team back to "not here", so it can check in again. */
export const undoCheckIn = mutation({
  args: { teamNumber: v.number() },
  returns: v.null(),
  handler: async (ctx, { teamNumber }) => {
    const me = await requireOrganizer(ctx);
    const team = await teamByNumber(ctx, teamNumber);
    if (!team) fail("NOT_FOUND", "That team isn't on the list.");
    if (team.checkIn === "none") return null;
    for (const row of await openForTeam(ctx, team)) await dismissRow(ctx, me, row);
    await ctx.db.patch("invTeams", team._id, { checkIn: "none", checkedInAt: undefined });
    await logHistory(ctx, me, "Undid check-in", `Team ${team.number}`);
    return null;
  },
});
