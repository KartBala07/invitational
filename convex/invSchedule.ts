/** The day's blocks: what is running, what is next, and how late it all is. */
import { v, type Infer } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireOrganizer, requireQueuer } from "./access";
import { getEvent } from "./invEvent";
import { fail } from "./invLib/errors";
import { logHistory } from "./invLib/history";
import {
  dayZero, delayMinutes, delaySentence, isOnDay, onlyThisDay, projectDay, suggestions, trustedNow,
} from "./invLib/schedule";
import { cleanLine, cleanWhole, type Checked } from "./invLib/validate";

const MAX_BLOCKS = 60;
const DAY_MINUTES = 24 * 60;

export async function getBlocks(ctx: QueryCtx | MutationCtx): Promise<Doc<"invBlocks">[]> {
  return await ctx.db.query("invBlocks").withIndex("by_plannedStartMin").take(MAX_BLOCKS);
}

const vBlock = v.object({
  id: v.id("invBlocks"), title: v.string(), plannedStartMin: v.number(), lengthMin: v.number(), shortestMin: v.number(),
  mustEndMin: v.union(v.number(), v.null()),
  state: v.union(v.literal("done"), v.literal("running"), v.literal("next"), v.literal("later"), v.literal("skipped")),
  expectedStart: v.number(), expectedEnd: v.number(), missesMustEndBy: v.number(),
});

/** Everything the Schedule page shows. Null until the event is set up. */
export const list = query({
  args: { now: v.number() },
  returns: v.union(v.null(), v.object({
    date: v.string(), timeZone: v.string(), isEventDay: v.boolean(), canEdit: v.boolean(),
    delayMin: v.number(), sentence: v.string(), blocks: v.array(vBlock),
    suggestions: v.array(v.object({
      blockId: v.id("invBlocks"), title: v.string(), fromMin: v.number(), toMin: v.number(), savesMin: v.number(),
    })),
  })),
  handler: async (ctx, args) => {
    const me = await requireQueuer(ctx);
    const event = await getEvent(ctx);
    if (!event) return null;
    const now = trustedNow(args.now, Date.now());
    const zero = dayZero(event);
    const blocks = await getBlocks(ctx);
    const canEdit = me.role !== "queuer";
    const delayMin = delayMinutes(blocks, zero, now);
    return {
      date: event.date, timeZone: event.timeZone, isEventDay: isOnDay(zero, now), canEdit,
      delayMin, sentence: delaySentence(delayMin),
      blocks: projectDay(blocks, zero, now).map((b) => ({
        id: b._id, title: b.title, plannedStartMin: b.plannedStartMin, lengthMin: b.lengthMin, shortestMin: b.shortestMin,
        mustEndMin: b.mustEndMin ?? null, state: b.state, expectedStart: b.expectedStart, expectedEnd: b.expectedEnd,
        missesMustEndBy: b.missesMustEndBy,
      })),
      suggestions: canEdit ? suggestions(blocks, zero, now).map(({ index, ...s }) => ({
        blockId: blocks[index]!._id, title: blocks[index]!.title, ...s,
      })) : [],
    };
  },
});

/** Today's blocks, with starts from any other day ignored, and the one asked for. */
async function load(ctx: MutationCtx, blockId: Id<"invBlocks">) {
  const event = await getEvent(ctx);
  if (!event) fail("NOT_READY", "Set up the event first.");
  const zero = dayZero(event);
  const blocks = (await getBlocks(ctx)).map((b) => onlyThisDay(b, zero));
  const block = blocks.find((b) => b._id === blockId);
  if (!block) fail("NOT_FOUND", "That block was deleted.");
  return { zero, blocks, block, running: blocks.find((b) => b.startedAt !== undefined && b.doneAt === undefined) };
}

/**
 * Start a block. `finishing` is the running block the person agreed to finish.
 * If something else is running by now, nothing changes and they are told.
 */
export const start = mutation({
  args: { blockId: v.id("invBlocks"), finishing: v.optional(v.id("invBlocks")) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const { zero, block, running } = await load(ctx, args.blockId);
    if (block.doneAt !== undefined) fail("CONFLICT", `${block.title} is already done. Undo that first.`);
    if (block.startedAt !== undefined) return null; // a second tap, or someone else got there first
    const now = Date.now();
    if (!isOnDay(zero, now)) fail("NOT_READY", "Blocks can only be started on the day of the event.");
    if (running && running._id !== args.finishing) {
      fail("CONFLICT", `${running.title} is running. Look again, then finish it and start this one.`);
    }
    if (running) await ctx.db.patch("invBlocks", running._id, { doneAt: now });
    await ctx.db.patch("invBlocks", block._id, { startedAt: now, doneAt: undefined });
    if (running) await logHistory(ctx, me, "Finished a schedule block", running.title);
    await logHistory(ctx, me, "Started a schedule block", block.title);
    return null;
  },
});

export const done = mutation({
  args: { blockId: v.id("invBlocks") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const { block } = await load(ctx, args.blockId);
    if (block.doneAt !== undefined) return null;
    if (block.startedAt === undefined) fail("CONFLICT", `${block.title} hasn't started yet.`);
    await ctx.db.patch("invBlocks", block._id, { doneAt: Date.now() });
    await logHistory(ctx, me, "Finished a schedule block", block.title);
    return null;
  },
});

/** Take back a start. If that start finished another block, that one is running again. */
export const undoStart = mutation({
  args: { blockId: v.id("invBlocks") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const { block, blocks } = await load(ctx, args.blockId);
    if (block.startedAt === undefined) return null;
    if (block.doneAt !== undefined) fail("CONFLICT", `${block.title} is already done. Undo that first.`);
    await ctx.db.patch("invBlocks", block._id, { startedAt: undefined });
    // start() stamps both with the same moment, which is how we know it did this.
    const finishedByIt = blocks.find((b) => b._id !== block._id && b.doneAt === block.startedAt);
    if (finishedByIt) await ctx.db.patch("invBlocks", finishedByIt._id, { doneAt: undefined });
    await logHistory(ctx, me, "Undid starting a schedule block", block.title);
    return null;
  },
});

export const undoDone = mutation({
  args: { blockId: v.id("invBlocks") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const { block, running } = await load(ctx, args.blockId);
    if (block.doneAt === undefined) return null;
    if (running) fail("CONFLICT", `${running.title} is running. Undo its start first.`);
    await ctx.db.patch("invBlocks", block._id, { doneAt: undefined });
    await logHistory(ctx, me, "Undid finishing a schedule block", block.title);
    return null;
  },
});

const vFields = v.object({
  title: v.string(), plannedStartMin: v.number(), lengthMin: v.number(), shortestMin: v.number(), mustEndMin: v.optional(v.number()),
});
/** Only what someone changed, so two people can edit one block. Null clears the must-end time. */
const vChanges = vFields.omit("mustEndMin").partial().extend({ mustEndMin: v.optional(v.union(v.number(), v.null())) });
function must<T>(checked: Checked<T>): T {
  if (!checked.ok) fail("INVALID", checked.message);
  return checked.value;
}
function cleanBlock(f: Infer<typeof vFields>) {
  const title = must(cleanLine(f.title, "Name", 80));
  const plannedStartMin = must(cleanWhole(f.plannedStartMin, "Start time", 0, DAY_MINUTES - 1));
  const lengthMin = must(cleanWhole(f.lengthMin, "Length", 1, 12 * 60));
  const shortestMin = must(cleanWhole(f.shortestMin, "Shortest length", 1, 12 * 60));
  if (shortestMin > lengthMin) fail("INVALID", "Shortest length can't be longer than the length.");
  if (plannedStartMin + lengthMin > DAY_MINUTES) fail("INVALID", "The block must end by midnight. Make it shorter or start it earlier.");
  const mustEndMin = f.mustEndMin === undefined ? undefined : must(cleanWhole(f.mustEndMin, "Must-end time", 1, DAY_MINUTES));
  if (mustEndMin !== undefined && mustEndMin < plannedStartMin + lengthMin) {
    fail("INVALID", "The must-end time is before the planned end. Make the block shorter or move the must-end time.");
  }
  return { title, plannedStartMin, lengthMin, shortestMin, mustEndMin };
}

export const add = mutation({
  args: vFields,
  returns: v.id("invBlocks"),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const block = cleanBlock(args);
    if ((await getBlocks(ctx)).length >= MAX_BLOCKS) fail("INVALID", `The schedule can have at most ${MAX_BLOCKS} blocks.`);
    const id = await ctx.db.insert("invBlocks", block);
    await logHistory(ctx, me, "Added a schedule block", block.title);
    return id;
  },
});

/** Change a block. Blocks are in time order, so a new start time also moves it. */
export const edit = mutation({
  args: { blockId: v.id("invBlocks"), fields: vChanges },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const old = await ctx.db.get("invBlocks", args.blockId);
    if (!old) fail("NOT_FOUND", "That block was deleted.");
    const { mustEndMin = old.mustEndMin, ...changes } = args.fields;
    const block = cleanBlock({
      title: old.title, plannedStartMin: old.plannedStartMin, lengthMin: old.lengthMin, shortestMin: old.shortestMin,
      ...changes, mustEndMin: mustEndMin ?? undefined,
    });
    await ctx.db.patch("invBlocks", args.blockId, block);
    await logHistory(ctx, me, "Changed a schedule block", block.title);
    return null;
  },
});

export const remove = mutation({
  args: { blockId: v.id("invBlocks") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const block = await ctx.db.get("invBlocks", args.blockId);
    if (!block) return null;
    await ctx.db.delete("invBlocks", args.blockId);
    await logHistory(ctx, me, "Deleted a schedule block", block.title);
    return null;
  },
});

/** Shorten a waiting block to catch up. Worked out again here; never shortens more than still helps. */
export const applySuggestion = mutation({
  args: { blockId: v.id("invBlocks"), fromMin: v.number(), toMin: v.number() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const { zero, blocks, block } = await load(ctx, args.blockId);
    if (block.lengthMin === args.toMin) return null; // a second tap
    const current = suggestions(blocks, zero, Date.now()).find((s) => blocks[s.index]!._id === block._id);
    if (!current || block.lengthMin !== args.fromMin || !Number.isInteger(args.toMin) || args.toMin > args.fromMin) {
      fail("CONFLICT", "The schedule has changed since. Look at the new suggestions.");
    }
    await ctx.db.patch("invBlocks", block._id, { lengthMin: Math.max(args.toMin, current.toMin) });
    await logHistory(ctx, me, "Shortened a schedule block to catch up", `${block.title}, from ${block.lengthMin} to ${Math.max(args.toMin, current.toMin)} minutes`);
    return null;
  },
});
