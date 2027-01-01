/** Problems on the day. Anyone on staff can report, take or fix one. */
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireQueuer, type Staff } from "./access";
import { fail } from "./invLib/errors";
import { logHistory } from "./invLib/history";
import { cleanLine, cleanText, type Checked } from "./invLib/validate";

const MAX_OPEN = 200;
const MAX_FIXED = 50;
type Status = Doc<"invIssues">["status"];

const newest = (ctx: QueryCtx, status: Status, count: number) =>
  ctx.db.query("invIssues").withIndex("by_status", (q) => q.eq("status", status)).order("desc").take(count);

/** Issues not fixed yet: urgent first, then nobody on it, then oldest. */
export async function unfixedIssues(ctx: QueryCtx): Promise<Doc<"invIssues">[]> {
  const rows = [...await newest(ctx, "open", MAX_OPEN), ...await newest(ctx, "working", MAX_OPEN)];
  return rows.sort((a, b) =>
    Number(b.urgent) - Number(a.urgent) || Number(a.status === "working") - Number(b.status === "working") || a.createdAt - b.createdAt);
}

/** Look up staff names, reading each person once. */
export function staffNames(ctx: QueryCtx): (id: Id<"invUsers"> | undefined) => Promise<string | null> {
  const seen = new Map<Id<"invUsers">, Promise<Doc<"invUsers"> | null>>();
  return async (id) => {
    if (id === undefined) return null;
    const row = seen.get(id) ?? ctx.db.get("invUsers", id);
    seen.set(id, row);
    return (await row)?.name ?? "Someone";
  };
}

const vIssue = v.object({
  id: v.id("invIssues"), title: v.string(), details: v.union(v.string(), v.null()), place: v.union(v.string(), v.null()),
  urgent: v.boolean(), status: v.union(v.literal("open"), v.literal("working"), v.literal("fixed")),
  reportedBy: v.string(), owner: v.union(v.string(), v.null()), isMine: v.boolean(),
  createdAt: v.number(), updatedAt: v.number(),
});

export const list = query({
  args: {},
  returns: v.object({ open: v.array(vIssue), fixed: v.array(vIssue) }),
  handler: async (ctx) => {
    const me = await requireQueuer(ctx);
    const nameOf = staffNames(ctx);
    const show = async (i: Doc<"invIssues">) => ({
      id: i._id, title: i.title, details: i.details ?? null, place: i.place ?? null, urgent: i.urgent, status: i.status,
      reportedBy: (await nameOf(i.reportedBy)) ?? "Someone", owner: await nameOf(i.ownerId), isMine: i.ownerId === me._id,
      createdAt: i.createdAt, updatedAt: i.updatedAt,
    });
    // The index is by report time. Read more than we show so an old issue fixed just now is included.
    const fixed = (await newest(ctx, "fixed", MAX_OPEN)).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_FIXED);
    return { open: await Promise.all((await unfixedIssues(ctx)).map(show)), fixed: await Promise.all(fixed.map(show)) };
  },
});

/** Who did what to one issue, oldest first. */
export const history = query({
  args: { issueId: v.id("invIssues") },
  returns: v.array(v.object({ by: v.string(), at: v.number(), change: v.string() })),
  handler: async (ctx, args) => {
    await requireQueuer(ctx);
    const nameOf = staffNames(ctx);
    const events = await ctx.db.query("invIssueEvents").withIndex("by_issueId", (q) => q.eq("issueId", args.issueId)).order("desc").take(100);
    return await Promise.all(events.reverse().map(async (e) => ({ by: (await nameOf(e.by)) ?? "Someone", at: e.at, change: e.change })));
  },
});

function must<T>(checked: Checked<T>): T {
  if (!checked.ok) fail("INVALID", checked.message);
  return checked.value;
}
const optional = (raw: string | undefined, clean: (raw: string) => Checked<string>) =>
  raw === undefined || raw.trim() === "" ? undefined : must(clean(raw)) || undefined;

export const report = mutation({
  args: { title: v.string(), details: v.optional(v.string()), place: v.optional(v.string()), urgent: v.boolean() },
  returns: v.id("invIssues"),
  handler: async (ctx, args) => {
    const me = await requireQueuer(ctx);
    const now = Date.now();
    const issueId = await ctx.db.insert("invIssues", {
      title: must(cleanLine(args.title, "What's wrong", 120)),
      details: optional(args.details, (raw) => cleanText(raw, "Details", 1000, 0)),
      place: optional(args.place, (raw) => cleanLine(raw, "Place", 80, 0)),
      urgent: args.urgent, status: "open", reportedBy: me._id, createdAt: now, updatedAt: now,
    });
    await ctx.db.insert("invIssueEvents", { issueId, by: me._id, at: now, change: args.urgent ? "Reported it as urgent" : "Reported it" });
    // The title stays out of the log: people sometimes type a name or number in it.
    await logHistory(ctx, me, args.urgent ? "Reported an urgent issue" : "Reported an issue");
    return issueId;
  },
});

async function find(ctx: MutationCtx, id: Id<"invIssues">) {
  const issue = await ctx.db.get("invIssues", id);
  if (!issue) fail("NOT_FOUND", "That issue is gone.");
  return issue;
}
async function move(ctx: MutationCtx, me: Staff, issue: Doc<"invIssues">, next: { status: Status; ownerId?: Id<"invUsers"> }, change: string, action: string) {
  const now = Date.now();
  await ctx.db.patch("invIssues", issue._id, { ...next, updatedAt: now });
  await ctx.db.insert("invIssueEvents", { issueId: issue._id, by: me._id, at: now, change });
  await logHistory(ctx, me, action);
}

/** Say "I'm on it". Taking it from someone else has to be asked for, so two taps don't swap owners. */
export const take = mutation({
  args: { issueId: v.id("invIssues"), takeOver: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireQueuer(ctx);
    const issue = await find(ctx, args.issueId);
    if (issue.status === "fixed") fail("CONFLICT", "That one is already fixed. Reopen it if it's still a problem.");
    if (issue.status === "working" && issue.ownerId === me._id) return null;
    if (issue.status === "working" && !args.takeOver) {
      fail("CONFLICT", `${(await staffNames(ctx)(issue.ownerId)) ?? "Someone"} is already on it.`);
    }
    await move(ctx, me, issue, { status: "working", ownerId: me._id }, issue.status === "working" ? "Took over" : "Took it", "Took an issue");
    return null;
  },
});

export const fix = mutation({
  args: { issueId: v.id("invIssues") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireQueuer(ctx);
    const issue = await find(ctx, args.issueId);
    if (issue.status === "fixed") return null;
    await move(ctx, me, issue, { status: "fixed" }, "Marked it fixed", "Fixed an issue");
    return null;
  },
});

/** Back to Open with nobody on it: a fix that didn't hold, or someone who can't do it after all. */
export const reopen = mutation({
  args: { issueId: v.id("invIssues") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireQueuer(ctx);
    const issue = await find(ctx, args.issueId);
    if (issue.status === "open") return null;
    await move(ctx, me, issue, { status: "open", ownerId: undefined }, issue.status === "fixed" ? "Reopened it" : "Put it back", "Reopened an issue");
    return null;
  },
});
