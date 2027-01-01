/** Messages from organizers to everyone, teams or staff. */
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type QueryCtx } from "./_generated/server";
import { requireOrganizer, requireQueuer } from "./access";
import { fail } from "./invLib/errors";
import { logHistory } from "./invLib/history";
import { HOUR, MINUTE } from "./invLib/time";
import { cleanText } from "./invLib/validate";
import { staffNames } from "./invIssues";

const MAX_TEXT = 280;
const MAX_TV_TEXT = 140; // it has to be readable across a room
const SHOWN = 10;
/** How far back a list looks. Removed ones are passed over, so read more than we show. */
const LOOK_BACK = 200;

async function recent(ctx: QueryCtx): Promise<Doc<"invAnnouncements">[]> {
  const rows = await ctx.db.query("invAnnouncements").withIndex("by_createdAt").order("desc").take(LOOK_BACK);
  return rows.filter((a) => a.removedAt === undefined);
}

/** The newest urgent announcement for everyone that should be on the TV now. */
export async function tvAnnouncement(ctx: QueryCtx, now: number): Promise<string | null> {
  // An hour is the longest one can show, so nothing older can count.
  const rows = await ctx.db.query("invAnnouncements").withIndex("by_createdAt", (q) => q.gte("createdAt", now - HOUR))
    .order("desc").take(LOOK_BACK);
  const show = rows.find((a) =>
    a.urgent && a.audience === "everyone" && a.removedAt === undefined && a.tvUntil !== undefined && a.tvUntil > now);
  return show?.text ?? null;
}

/** For the private team link page: what teams should see, newest first. */
export async function teamList(ctx: QueryCtx): Promise<{ text: string; urgent: boolean; at: number }[]> {
  return (await recent(ctx)).filter((a) => a.audience !== "staff").slice(0, SHOWN)
    .map((a) => ({ text: a.text, urgent: a.urgent, at: a.createdAt }));
}

/** Public on purpose: the event page shows announcements for everyone. Text and time only. */
export const publicList = query({
  args: {},
  returns: v.array(v.object({ text: v.string(), urgent: v.boolean(), at: v.number() })),
  handler: async (ctx) => (await recent(ctx)).filter((a) => a.audience === "everyone").slice(0, SHOWN)
    .map((a) => ({ text: a.text, urgent: a.urgent, at: a.createdAt })),
});

const vAudience = v.union(v.literal("everyone"), v.literal("teams"), v.literal("staff"));

export const list = query({
  args: {},
  returns: v.array(v.object({
    id: v.id("invAnnouncements"), text: v.string(), audience: vAudience, urgent: v.boolean(),
    tvUntil: v.union(v.number(), v.null()), by: v.string(), at: v.number(),
  })),
  handler: async (ctx) => {
    await requireQueuer(ctx);
    const nameOf = staffNames(ctx);
    return await Promise.all((await recent(ctx)).slice(0, 50).map(async (a) => ({
      id: a._id, text: a.text, audience: a.audience, urgent: a.urgent, tvUntil: a.tvUntil ?? null,
      by: (await nameOf(a.createdBy)) ?? "Someone", at: a.createdAt,
    })));
  },
});

export const post = mutation({
  args: {
    text: v.string(), audience: vAudience, urgent: v.boolean(),
    tvMinutes: v.optional(v.union(v.literal(5), v.literal(15), v.literal(30), v.literal(60))),
  },
  returns: v.id("invAnnouncements"),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const text = cleanText(args.text, "Announcement", MAX_TEXT);
    if (!text.ok) fail("INVALID", text.message);
    if (args.tvMinutes !== undefined) {
      if (!args.urgent || args.audience !== "everyone") fail("INVALID", "Only an urgent announcement for everyone can show on the TV.");
      if ([...text.value].length > MAX_TV_TEXT) fail("INVALID", `Keep it to ${MAX_TV_TEXT} characters so people can read it on the TV.`);
    }
    const now = Date.now();
    const id = await ctx.db.insert("invAnnouncements", {
      text: text.value, audience: args.audience, urgent: args.urgent, createdBy: me._id, createdAt: now,
      tvUntil: args.tvMinutes === undefined ? undefined : now + args.tvMinutes * MINUTE,
    });
    await logHistory(ctx, me, `Posted an announcement for ${args.audience}${args.tvMinutes === undefined ? "" : " and the TV"}`);
    return id;
  },
});

/** Take it off the TV now. It stays in the lists. */
export const stopTv = mutation({
  args: { id: v.id("invAnnouncements") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const row = await ctx.db.get("invAnnouncements", args.id);
    if (!row || row.tvUntil === undefined) return null;
    await ctx.db.patch("invAnnouncements", args.id, { tvUntil: undefined });
    await logHistory(ctx, me, "Took an announcement off the TV");
    return null;
  },
});

export const remove = mutation({
  args: { id: v.id("invAnnouncements") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const row = await ctx.db.get("invAnnouncements", args.id);
    if (!row || row.removedAt !== undefined) return null;
    await ctx.db.patch("invAnnouncements", args.id, { removedAt: Date.now(), tvUntil: undefined });
    await logHistory(ctx, me, "Removed an announcement");
    return null;
  },
});
