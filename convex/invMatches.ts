/** The match list: import, and changes to one match. Organizers only. */
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireOrganizer } from "./access";
import { MAX_STEPS, acceptedTeams, allMatches, getQueue, saveQueue } from "./invQueue";
import { fail } from "./invLib/errors";
import { logHistory } from "./invLib/history";
import { MAX_MATCHES, checkMatch, cleanLabel, matchName, placesOf, readMatches, sidesOf, teamsIn, type MatchTeams } from "./invLib/matches";
import { notStarted, playedOrders, usedThrough } from "./invLib/queue";

type Ctx = QueryCtx | MutationCtx;

// Steps are trimmed as they are added, so this reads them all.
const allSteps = (ctx: Ctx) => ctx.db.query("invQueueSteps").withIndex("by_version").take(MAX_STEPS * 2);

/** What has happened to each match so far, and which ones can still change. */
async function progress(ctx: Ctx) {
  const queue = await getQueue(ctx);
  const steps = await allSteps(ctx);
  const past = steps.map((s) => s.before);
  const played = playedOrders(queue, past);
  const used = usedThrough(queue, past);
  const statusOf = (m: Doc<"invMatches">) =>
    m.order === queue.onField ? "onField" as const
      : m.order === queue.queuing ? "queuing" as const
        : m.skipped ? "skipped" as const
          : played.has(m.order) ? "played" as const : "later" as const;
  return {
    started: !notStarted(queue) || steps.length > 0, used, statusOf,
    canEdit: (m: Doc<"invMatches">) => m.order !== queue.onField && m.order !== queue.queuing && !played.has(m.order),
  };
}

const vPlaces = v.array(v.union(v.number(), v.null()));
const vProblem = v.object({ line: v.union(v.null(), v.number()), message: v.string() });

/** Check pasted text without saving anything. */
export const preview = query({
  args: { text: v.string() },
  returns: v.object({
    matches: v.array(v.object({ label: v.string(), red: vPlaces, blue: vPlaces })),
    problems: v.array(vProblem),
    more: v.number(), // problems found beyond the ones listed
    idle: v.array(v.number()), // accepted teams with no match. Worth a look, but not a mistake
  }),
  handler: async (ctx, { text }) => {
    await requireOrganizer(ctx);
    const accepted = await acceptedTeams(ctx);
    const result = readMatches(text, accepted);
    const playing = new Set(result.matches.flatMap(teamsIn));
    return { ...result, idle: [...accepted].filter((n) => !playing.has(n)).sort((a, b) => a - b) };
  },
});

/** Replace the whole list. Once queuing has started this needs `startOver`, because it clears the queue. */
export const save = mutation({
  args: { text: v.string(), startOver: v.boolean() },
  returns: v.union(
    v.object({ status: v.literal("saved"), count: v.number() }),
    v.object({ status: v.literal("problems"), problems: v.array(vProblem), more: v.number() }),
    v.object({ status: v.literal("started") }),
  ),
  handler: async (ctx, { text, startOver }) => {
    const me = await requireOrganizer(ctx);
    const { matches, problems, more } = readMatches(text, await acceptedTeams(ctx));
    if (problems.length > 0) return { status: "problems" as const, problems, more };
    const { started } = await progress(ctx);
    if (started && !startOver) return { status: "started" as const };

    for (const m of await allMatches(ctx)) await ctx.db.delete("invMatches", m._id);
    for (const s of await allSteps(ctx)) await ctx.db.delete("invQueueSteps", s._id);
    for (const [i, m] of matches.entries()) await ctx.db.insert("invMatches", { order: i + 1, ...m, here: [], skipped: false });
    await saveQueue(ctx, { finished: false });
    await logHistory(ctx, me, started ? "Replaced the match list and restarted the queue" : "Saved the match list", `${matches.length} matches`);
    return { status: "saved" as const, count: matches.length };
  },
});

export const list = query({
  args: {},
  returns: v.object({
    matches: v.array(v.object({
      id: v.id("invMatches"), order: v.number(), label: v.string(), red: vPlaces, blue: vPlaces,
      status: v.union(v.literal("onField"), v.literal("queuing"), v.literal("played"), v.literal("skipped"), v.literal("later")),
      canEdit: v.boolean(), canDelete: v.boolean(),
    })),
    /** A new match can go at this place or later. */
    firstOpen: v.number(),
  }),
  handler: async (ctx) => {
    await requireOrganizer(ctx);
    const { used, statusOf, canEdit } = await progress(ctx);
    return {
      matches: (await allMatches(ctx)).map((m) => ({
        id: m._id, order: m.order, label: m.label, ...sidesOf(placesOf(m)),
        status: statusOf(m), canEdit: canEdit(m), canDelete: m.order > used,
      })),
      firstOpen: used + 1,
    };
  },
});

/** A clean match, or a clear refusal. `others` are the matches it must not clash with. */
async function checked(ctx: Ctx, input: MatchTeams, others: Doc<"invMatches">[]): Promise<MatchTeams> {
  const label = cleanLabel(input.label);
  if (!label.ok) fail("INVALID", label.message);
  if (others.some((m) => m.label.toLowerCase() === label.value.toLowerCase())) {
    fail("CONFLICT", `There's already a ${matchName(label.value)}. Each match needs its own number.`);
  }
  // Before the other checks, so a huge list can't make a huge message.
  if (input.red.length > 3 || input.blue.length > 3) fail("INVALID", "A match has three red places and three blue places at most.");
  const match = { label: label.value, ...sidesOf(placesOf(input)) };
  const problems = checkMatch(match, await acceptedTeams(ctx));
  if (problems.length > 0) fail("INVALID", problems.join(" "));
  return match;
}

const matchArgs = { label: v.string(), red: vPlaces, blue: vPlaces };

export const add = mutation({
  args: { ...matchArgs, place: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { place, ...input }) => {
    const me = await requireOrganizer(ctx);
    const matches = await allMatches(ctx);
    if (matches.length >= MAX_MATCHES) fail("INVALID", `The most you can save is ${MAX_MATCHES} matches.`);
    const match = await checked(ctx, input, matches);
    const end = matches.length + 1;
    const order = place ?? end;
    const { used } = await progress(ctx);
    if (!Number.isInteger(order) || order <= used || order > end) {
      fail("CONFLICT", "A new match can't go there, because queuing has already passed that place. Choose a later one.");
    }
    for (const m of matches) if (m.order >= order) await ctx.db.patch("invMatches", m._id, { order: m.order + 1 });
    await ctx.db.insert("invMatches", { order, ...match, here: [], skipped: false });
    await keepQueue(ctx, true);
    await logHistory(ctx, me, "Added a match", matchName(match.label));
    return null;
  },
});

export const edit = mutation({
  args: {
    id: v.id("invMatches"), label: v.optional(v.string()),
    /** The six places, red then blue. Null leaves that place as it is, so two people can fix different ones. "empty" empties it. */
    teams: v.optional(v.array(v.union(v.number(), v.null(), v.literal("empty")))),
  },
  returns: v.null(),
  handler: async (ctx, { id, label, teams: typed }) => {
    const me = await requireOrganizer(ctx);
    const current = await ctx.db.get("invMatches", id);
    if (!current) fail("NOT_FOUND", "That match isn't on the list any more.");
    if (!(await progress(ctx)).canEdit(current)) {
      fail("CONFLICT", `${matchName(current.label)} can't be changed, because it's queuing, on the field or already played.`);
    }
    const old = placesOf(current);
    if (typed && typed.length !== old.length) fail("INVALID", "Send all six places: three red, then three blue.");
    const all = old.map((n, i) => (typed?.[i] === "empty" ? null : typed?.[i] ?? n));
    const input = { label: label ?? current.label, ...sidesOf(all) };
    const match = await checked(ctx, input, (await allMatches(ctx)).filter((m) => m._id !== id));
    const teams = teamsIn(match);
    await ctx.db.patch("invMatches", id, { ...match, here: current.here.filter((n) => teams.includes(n)) });
    await logHistory(ctx, me, "Changed a match", matchName(match.label));
    return null;
  },
});

export const remove = mutation({
  args: { id: v.id("invMatches") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const me = await requireOrganizer(ctx);
    const current = await ctx.db.get("invMatches", id);
    if (!current) return null; // Already gone, which is what they wanted.
    // Deleting moves later matches up, so nothing the queue or Undo points to may come after it.
    if (current.order <= (await progress(ctx)).used) {
      fail("CONFLICT", `${matchName(current.label)} can't be deleted, because queuing has already passed it. If it comes up, skip it on the Queue page.`);
    }
    await ctx.db.delete("invMatches", id);
    for (const m of await allMatches(ctx)) if (m.order > current.order) await ctx.db.patch("invMatches", m._id, { order: m.order - 1 });
    await keepQueue(ctx);
    await logHistory(ctx, me, "Deleted a match", matchName(current.label));
    return null;
  },
});

/** Places have moved: give the queue a new version so a jump from an old screen can't land on the wrong match. */
async function keepQueue(ctx: MutationCtx, added = false) {
  const queue = await getQueue(ctx);
  // With a new match to play, the day isn't over after all.
  await saveQueue(ctx, added ? { ...queue, finished: false } : queue);
}
