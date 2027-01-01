/** The one event this app runs, and its settings. */
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { DAY, dayBounds } from "./invLib/time";

export const DEFAULT_TIME_ZONE = "America/Los_Angeles";

export async function getEvent(ctx: QueryCtx | MutationCtx): Promise<Doc<"invEvent"> | null> {
  return await ctx.db.query("invEvent").withIndex("by_key", (q) => q.eq("key", "event")).unique();
}

/** Create the event with made-up defaults, 30 days out, if there isn't one. */
export async function ensureEvent(ctx: MutationCtx): Promise<Doc<"invEvent">> {
  const existing = await getEvent(ctx);
  if (existing) return existing;
  const date = new Date(Date.now() + 30 * DAY).toISOString().slice(0, 10);
  const id = await ctx.db.insert("invEvent", {
    key: "event", name: "Citrus Invitational", venue: "Orchard Hall, 100 Example Way", date,
    timeZone: DEFAULT_TIME_ZONE, teamCap: 36, arrivalInfo: "Go to the pit desk inside the main doors. Someone will show you to your pit.",
    registrationOpen: true, isDemo: false, ...dayBounds(date, DEFAULT_TIME_ZONE),
  });
  return (await ctx.db.get("invEvent", id))!;
}

/** What anyone may know about the event. */
export const publicInfo = query({
  args: {},
  returns: v.union(v.null(), v.object({
    name: v.string(), venue: v.string(), date: v.string(), timeZone: v.string(), registrationOpen: v.boolean(),
  })),
  handler: async (ctx) => {
    const e = await getEvent(ctx);
    return e && { name: e.name, venue: e.venue, date: e.date, timeZone: e.timeZone, registrationOpen: e.registrationOpen };
  },
});
