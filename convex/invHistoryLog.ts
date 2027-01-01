/** Who changed what, newest first. Entries never hold contact details, so organizers may read them all. */
import { v } from "convex/values";
import { query } from "./_generated/server";
import { requireOrganizer } from "./access";

export const latest = query({
  args: {},
  returns: v.array(v.object({
    id: v.id("invHistory"), at: v.number(), who: v.string(), what: v.string(), subject: v.optional(v.string()),
  })),
  handler: async (ctx) => {
    await requireOrganizer(ctx);
    const entries = await ctx.db.query("invHistory").withIndex("by_at").order("desc").take(200);
    return entries.map((e) => ({
      id: e._id, at: e.at, who: e.byLabel, what: e.action, ...(e.subject === undefined ? {} : { subject: e.subject }),
    }));
  },
});
