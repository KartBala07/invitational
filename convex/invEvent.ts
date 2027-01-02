/** The one event this app runs, and its settings. */
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireOrganizer } from "./access";
import { fail } from "./invLib/errors";
import { logHistory } from "./invLib/history";
import { DAY, HOUR, dayBounds, isDate, isTimeZone } from "./invLib/time";
import { cleanLine, cleanText, cleanWhole, type Checked } from "./invLib/validate";

export const DEFAULT_TIME_ZONE = "America/Los_Angeles";
/** Everyone who ever had an account, removed people included. invStaff.ts keeps the table within this. */
export const MAX_PEOPLE = 500;
export const MAX_TEAM_CAP = 200;
const LINKS_PER_RUN = 500;

/** When each kind of access ends, for an event that ends at `endsAt`. */
export const expiry = {
  checkInCode: (endsAt: number) => endsAt + 6 * HOUR,
  teamLink: (endsAt: number) => endsAt,
  eventCode: (endsAt: number) => endsAt + 12 * HOUR,
  tv: (endsAt: number, approvedAt: number) => Math.max(endsAt, approvedAt) + 12 * HOUR,
};

export async function getEvent(ctx: QueryCtx | MutationCtx): Promise<Doc<"invEvent"> | null> {
  return await ctx.db.query("invEvent").withIndex("by_key", (q) => q.eq("key", "event")).unique();
}

/** Whether to show the fee. An event from before this setting keeps showing it if any team's fee was marked. */
export async function showsFee(ctx: QueryCtx | MutationCtx, event: Doc<"invEvent"> | null): Promise<boolean> {
  if (event?.teamsPayFee !== undefined) return event.teamsPayFee;
  for await (const team of ctx.db.query("invTeams")) if (team.feeReceived) return true;
  return false;
}

/** Create the event with made-up defaults, 30 days out, if there isn't one. */
export async function ensureEvent(ctx: MutationCtx): Promise<Doc<"invEvent">> {
  const existing = await getEvent(ctx);
  if (existing) return existing;
  const date = new Date(Date.now() + 30 * DAY).toISOString().slice(0, 10);
  const id = await ctx.db.insert("invEvent", {
    key: "event", name: "Citrus Invitational", venue: "Orchard Hall, 100 Example Way", date,
    timeZone: DEFAULT_TIME_ZONE, teamCap: 12, teamsPayFee: false,
    arrivalInfo: "Go to Event Admin inside the main doors. Pits are first come, first served, so you can choose one there.",
    registrationOpen: true, isDemo: false, ...dayBounds(date, DEFAULT_TIME_ZONE),
  });
  return (await ctx.db.get("invEvent", id))!;
}

/** What anyone may know about the event. */
export const publicInfo = query({
  args: {},
  returns: v.union(v.null(), v.object({
    name: v.string(), venue: v.string(), date: v.string(), timeZone: v.string(), registrationOpen: v.boolean(),
    mostPeople: v.union(v.null(), v.number()),
  })),
  handler: async (ctx) => {
    const e = await getEvent(ctx);
    return e && {
      name: e.name, venue: e.venue, date: e.date, timeZone: e.timeZone, registrationOpen: e.registrationOpen, mostPeople: e.mostPeople ?? null,
    };
  },
});

const must = <T>(checked: Checked<T>): T => (checked.ok ? checked.value : fail("INVALID", checked.message));

/** One more than the largest cap is enough to know whether a cap is too small. */
async function countAccepted(ctx: QueryCtx | MutationCtx): Promise<number> {
  return (await ctx.db.query("invTeams").withIndex("by_status", (q) => q.eq("status", "accepted")).take(MAX_TEAM_CAP + 1)).length;
}

export const settings = query({
  args: {},
  returns: v.union(v.null(), v.object({
    name: v.string(), venue: v.string(), date: v.string(), timeZone: v.string(), teamCap: v.number(), mostPeople: v.union(v.null(), v.number()),
    teamsPayFee: v.boolean(), beforeYouCome: v.string(), arrivalInfo: v.string(), registrationOpen: v.boolean(), isDemo: v.boolean(), acceptedTeams: v.number(),
  })),
  handler: async (ctx) => {
    await requireOrganizer(ctx);
    const e = await getEvent(ctx);
    return e && {
      name: e.name, venue: e.venue, date: e.date, timeZone: e.timeZone, teamCap: e.teamCap,
      mostPeople: e.mostPeople ?? null, teamsPayFee: await showsFee(ctx, e), beforeYouCome: e.beforeYouCome ?? "", arrivalInfo: e.arrivalInfo,
      registrationOpen: e.registrationOpen, isDemo: e.isDemo, acceptedTeams: await countAccepted(ctx),
    };
  },
});

/** Send only what changed, so two people editing different settings don't undo each other. */
export const updateSettings = mutation({
  args: {
    name: v.optional(v.string()), venue: v.optional(v.string()), date: v.optional(v.string()), timeZone: v.optional(v.string()),
    teamCap: v.optional(v.number()), /** Null takes the limit away. */ mostPeople: v.optional(v.union(v.null(), v.number())),
    teamsPayFee: v.optional(v.boolean()), /** Public. Blank takes it away. */ beforeYouCome: v.optional(v.string()), arrivalInfo: v.optional(v.string()), registrationOpen: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const by = await requireOrganizer(ctx);
    const event = await getEvent(ctx);
    if (!event) fail("NOT_FOUND", "The event isn't set up yet.");
    const change: Partial<Pick<Doc<"invEvent">, "name" | "venue" | "teamCap" | "mostPeople" | "teamsPayFee" | "beforeYouCome" | "arrivalInfo" | "registrationOpen">> = {};
    if (args.name !== undefined) change.name = must(cleanLine(args.name, "Event name", 80));
    if (args.venue !== undefined) change.venue = must(cleanLine(args.venue, "Venue", 200));
    if (args.arrivalInfo !== undefined) change.arrivalInfo = must(cleanText(args.arrivalInfo, "Where to go", 500));
    if (args.registrationOpen !== undefined) change.registrationOpen = args.registrationOpen;
    if (args.beforeYouCome !== undefined) change.beforeYouCome = must(cleanText(args.beforeYouCome, "Before you come", 2000, 0)) || undefined;
    if (args.teamsPayFee !== undefined) change.teamsPayFee = args.teamsPayFee;
    if (args.mostPeople !== undefined) change.mostPeople = args.mostPeople === null ? undefined : must(cleanWhole(args.mostPeople, "Most people per team", 1, 500));
    if (args.teamCap !== undefined) {
      change.teamCap = must(cleanWhole(args.teamCap, "Team limit", 1, MAX_TEAM_CAP));
      const accepted = await countAccepted(ctx);
      if (change.teamCap < accepted) fail("INVALID", `${accepted} teams are already accepted, so the team limit can't be lower than ${accepted}.`);
    }
    const date = args.date ?? event.date;
    const timeZone = args.timeZone ?? event.timeZone;
    if (!isDate(date)) fail("INVALID", "Choose a real date.");
    if (timeZone.length > 64 || !isTimeZone(timeZone)) fail("INVALID", "Choose a time zone from the list.");
    const moved = date !== event.date || timeZone !== event.timeZone;
    if (moved) {
      // A wrong year would end every link now, or keep contact details for decades.
      const { endsAt } = dayBounds(date, timeZone);
      if (endsAt <= Date.now()) fail("INVALID", "That date has passed. Choose today or a later date.");
      if (endsAt > Date.now() + 2 * 366 * DAY) fail("INVALID", "Choose a date in the next two years.");
    }
    await ctx.db.patch("invEvent", event._id, change);
    if (moved) await moveEvent(ctx, event, date, timeZone);
    const changed = Object.keys(change).length > 0;
    if (changed || moved) await logHistory(ctx, by, moved ? "Moved the event" : "Changed the event settings", moved ? `${date} (${timeZone})` : undefined);
    return null;
  },
});

/** Put the event on another day, and move the end of everything that ends with it. */
export async function moveEvent(ctx: MutationCtx, event: Doc<"invEvent">, date: string, timeZone: string): Promise<void> {
  const now = Date.now();
  const bounds = dayBounds(date, timeZone);
  const { endsAt } = bounds;
  await ctx.db.patch("invEvent", event._id, { date, timeZone, ...bounds, contactsDeletedAt: undefined });
  // Only live ones move. Something that already ended or was turned off must not come back.
  // At most one check-in code is live, and it is the newest.
  for (const code of await ctx.db.query("invCheckInCodes").order("desc").take(20)) {
    if (code.revokedAt === undefined && code.expiresAt > now) {
      await ctx.db.patch("invCheckInCodes", code._id, { expiresAt: expiry.checkInCode(endsAt) });
    }
  }
  for (const person of await ctx.db.query("invUsers").take(MAX_PEOPLE)) {
    if (person.active && person.codeHash && (person.codeExpiresAt ?? 0) > now) {
      await ctx.db.patch("invUsers", person._id, { codeExpiresAt: expiry.eventCode(endsAt) });
    }
  }
  for (const tv of await ctx.db.query("invTvs").order("desc").take(500)) {
    if (tv.revokedAt === undefined && tv.expiresAt > now) {
      await ctx.db.patch("invTvs", tv._id, { expiresAt: expiry.tv(endsAt, tv.approvedAt) });
    }
  }
  await moveTeamLinks(ctx, null, now);
}

/** Links can outnumber teams, because making a new one keeps the old row. Any past the first batch follow right after. */
async function moveTeamLinks(ctx: MutationCtx, cursor: string | null, liveAt: number): Promise<void> {
  const event = await getEvent(ctx); // read again: the date may have moved since the last batch
  if (!event) return;
  const links = await ctx.db.query("invTeamLinks").paginate({ cursor, numItems: LINKS_PER_RUN });
  for (const link of links.page) {
    if (link.revokedAt === undefined && link.expiresAt > liveAt) {
      await ctx.db.patch("invTeamLinks", link._id, { expiresAt: expiry.teamLink(event.endsAt) });
    }
  }
  if (!links.isDone) await ctx.scheduler.runAfter(0, internal.invEvent.moveMoreTeamLinks, { cursor: links.continueCursor, liveAt });
}

export const moveMoreTeamLinks = internalMutation({
  args: { cursor: v.string(), liveAt: v.number() },
  returns: v.null(),
  handler: async (ctx, { cursor, liveAt }) => {
    await moveTeamLinks(ctx, cursor, liveAt);
    return null;
  },
});
