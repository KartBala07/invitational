/** Volunteer shifts: where, when, who, and how many are still needed. */
import { v, type Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireOrganizer, requireQueuer } from "./access";
import { fail } from "./invLib/errors";
import { logHistory } from "./invLib/history";
import { cleanLine, cleanWhole, type Checked } from "./invLib/validate";

const MAX_SHIFTS = 200;
const MAX_PEOPLE = 50;
const MAX_STAFF = 500;

type Person = { id: Id<"invUsers">; name: string };
export type FilledShift = Omit<Doc<"invShifts">, "people"> & { people: Person[]; missing: number };

/** Shifts in time order. Removed staff are left out, so they don't fill a place. */
export async function filledShifts(ctx: QueryCtx): Promise<FilledShift[]> {
  const shifts = await ctx.db.query("invShifts").withIndex("by_startMin").take(MAX_SHIFTS);
  const ids = [...new Set(shifts.flatMap((s) => s.people))];
  const users = new Map((await Promise.all(ids.map((id) => ctx.db.get("invUsers", id)))).flatMap((u) => (u?.active ? [[u._id, u.name] as const] : [])));
  return shifts.map((s) => {
    const people = [...new Set(s.people)].flatMap((id) => { const name = users.get(id); return name === undefined ? [] : [{ id, name }]; });
    return { ...s, people, missing: Math.max(0, s.needed - people.length) };
  });
}

/** People on two shifts at once. Back-to-back shifts are fine. */
export function overlapsFor(shift: FilledShift, all: FilledShift[]): { name: string; otherTitle: string }[] {
  return all.filter((o) => o._id !== shift._id && o.startMin < shift.endMin && shift.startMin < o.endMin)
    .flatMap((o) => shift.people.filter((p) => o.people.some((x) => x.id === p.id)).map((p) => ({ name: p.name, otherTitle: o.title })));
}

export const list = query({
  args: {},
  returns: v.object({
    canEdit: v.boolean(),
    shifts: v.array(v.object({
      id: v.id("invShifts"), title: v.string(), place: v.union(v.string(), v.null()), startMin: v.number(), endMin: v.number(),
      needed: v.number(), missing: v.number(), isMine: v.boolean(),
      people: v.array(v.object({ id: v.id("invUsers"), name: v.string() })),
      overlaps: v.array(v.object({ name: v.string(), otherTitle: v.string() })),
    })),
  }),
  handler: async (ctx) => {
    const me = await requireQueuer(ctx);
    const all = await filledShifts(ctx);
    return {
      canEdit: me.role !== "queuer",
      shifts: all.map((s) => ({
        id: s._id, title: s.title, place: s.place ?? null, startMin: s.startMin, endMin: s.endMin, needed: s.needed,
        missing: s.missing, isMine: s.people.some((p) => p.id === me._id), people: s.people, overlaps: overlapsFor(s, all),
      })),
    };
  },
});

/** Active staff to choose from. Names only. */
export const people = query({
  args: {},
  returns: v.array(v.object({ id: v.id("invUsers"), name: v.string() })),
  handler: async (ctx) => {
    await requireOrganizer(ctx);
    const users = await ctx.db.query("invUsers").order("desc").take(MAX_STAFF);
    return users.filter((u) => u.active).map((u) => ({ id: u._id, name: u.name })).sort((a, b) => a.name.localeCompare(b.name));
  },
});

const vFields = v.object({ title: v.string(), place: v.optional(v.string()), startMin: v.number(), endMin: v.number(), needed: v.number() });
function must<T>(checked: Checked<T>): T {
  if (!checked.ok) fail("INVALID", checked.message);
  return checked.value;
}
function cleanShift(f: Infer<typeof vFields>) {
  const title = must(cleanLine(f.title, "Job", 80));
  const place = f.place === undefined ? undefined : must(cleanLine(f.place, "Place", 80, 0)) || undefined;
  const startMin = must(cleanWhole(f.startMin, "Start time", 0, 24 * 60 - 1));
  const endMin = must(cleanWhole(f.endMin, "End time", 1, 24 * 60));
  if (endMin <= startMin) fail("INVALID", "The end time must be after the start time.");
  return { title, place, startMin, endMin, needed: must(cleanWhole(f.needed, "People needed", 1, MAX_PEOPLE)) };
}

export const add = mutation({
  args: vFields,
  returns: v.id("invShifts"),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const shift = cleanShift(args);
    if ((await ctx.db.query("invShifts").take(MAX_SHIFTS)).length >= MAX_SHIFTS) fail("INVALID", `There can be at most ${MAX_SHIFTS} shifts.`);
    const id = await ctx.db.insert("invShifts", { ...shift, people: [] });
    await logHistory(ctx, me, "Added a shift", shift.title);
    return id;
  },
});

async function find(ctx: MutationCtx, id: Id<"invShifts">) {
  const shift = await ctx.db.get("invShifts", id);
  if (!shift) fail("NOT_FOUND", "That shift was deleted.");
  return shift;
}

export const edit = mutation({
  args: { shiftId: v.id("invShifts"), fields: vFields.partial() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const { title, place, startMin, endMin, needed } = await find(ctx, args.shiftId);
    const shift = cleanShift({ title, place, startMin, endMin, needed, ...args.fields });
    await ctx.db.patch("invShifts", args.shiftId, shift);
    await logHistory(ctx, me, "Changed a shift", shift.title);
    return null;
  },
});

/** Put one person on a shift or take them off. One at a time, so two organizers don't undo each other. */
export const assign = mutation({
  args: { shiftId: v.id("invShifts"), userId: v.id("invUsers"), on: v.boolean() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const shift = await find(ctx, args.shiftId);
    if (shift.people.includes(args.userId) === args.on) return null;
    const user = await ctx.db.get("invUsers", args.userId);
    if (args.on && !user?.active) fail("NOT_FOUND", "That person is no longer on staff.");
    let next = shift.people.filter((id) => id !== args.userId);
    if (args.on) {
      // Drop removed staff while we're here, so they don't use up the limit.
      const rows = await Promise.all(next.map((id) => ctx.db.get("invUsers", id)));
      next = [...next.filter((_, i) => rows[i]?.active), args.userId];
      if (next.length > MAX_PEOPLE) fail("INVALID", `A shift can have at most ${MAX_PEOPLE} people.`);
    }
    await ctx.db.patch("invShifts", args.shiftId, { people: next });
    await logHistory(ctx, me, args.on ? "Put someone on a shift" : "Took someone off a shift", shift.title);
    return null;
  },
});

export const remove = mutation({
  args: { shiftId: v.id("invShifts") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const shift = await ctx.db.get("invShifts", args.shiftId);
    if (!shift) return null;
    await ctx.db.delete("invShifts", args.shiftId);
    await logHistory(ctx, me, "Deleted a shift", shift.title);
    return null;
  },
});
