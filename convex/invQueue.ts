/** Queue control. Every tap carries the version the phone saw, so two taps at once move one match. */
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireQueuer, type Staff } from "./access";
import { fail } from "./invLib/errors";
import { logHistory } from "./invLib/history";
import { MAX_MATCHES, PLACES, checkMatch, matchName, placesOf, sidesOf, teamsIn, type Place } from "./invLib/matches";
import * as rules from "./invLib/queue";

type Ctx = QueryCtx | MutationCtx;
export type Queue = rules.QueueState & { version: number; played: number[] };

/** More than three steps for every match of the longest day. Undo and the list of played matches both need the whole day. */
export const MAX_STEPS = 1000;

const findQueue = (ctx: Ctx) => ctx.db.query("invQueue").withIndex("by_key", (q) => q.eq("key", "queue")).unique();

export async function getQueue(ctx: Ctx): Promise<Queue> {
  const row = await findQueue(ctx);
  // A queue saved before the played list existed works it out from its steps.
  const played = row?.played ?? (row ? await playedSoFar(ctx, row) : []);
  return { version: row?.version ?? 0, onField: row?.onField, queuing: row?.queuing, finished: row?.finished ?? false, played };
}

async function playedSoFar(ctx: Ctx, state: rules.QueueState): Promise<number[]> {
  const steps = await ctx.db.query("invQueueSteps").withIndex("by_version").take(MAX_STEPS + 50);
  return [...rules.playedOrders(state, steps.map((s) => s.before))];
}

/** Save the queue under a new version. Phones still showing the old one can't change it. Save or delete the step first. */
export async function saveQueue(ctx: MutationCtx, state: rules.QueueState, newVersion?: number): Promise<number> {
  const row = await findQueue(ctx);
  const version = newVersion ?? (row?.version ?? 0) + 1;
  const played = await playedSoFar(ctx, state);
  // Named one by one: a missing field must clear the saved one.
  const value = { version, onField: state.onField, queuing: state.queuing, finished: state.finished, played, updatedAt: Date.now() };
  if (row) await ctx.db.patch("invQueue", row._id, value);
  else await ctx.db.insert("invQueue", { key: "queue", ...value });
  return version;
}

export const allMatches = (ctx: Ctx) => ctx.db.query("invMatches").withIndex("by_order").take(MAX_MATCHES);

export const matchAt = (ctx: Ctx, order: number) =>
  ctx.db.query("invMatches").withIndex("by_order", (q) => q.eq("order", order)).unique();

/** The matches to show after the one being queued, soonest first. */
export async function upcoming(ctx: Ctx, queue: Queue, count: number): Promise<Doc<"invMatches">[]> {
  const found: Doc<"invMatches">[] = [];
  const from = queue.queuing ?? queue.onField ?? 0;
  // Later matches, then any that a jump ahead passed over. The same order as nextAfter in invLib/queue.ts.
  for (const part of [
    ctx.db.query("invMatches").withIndex("by_order", (q) => q.gt("order", from)),
    ctx.db.query("invMatches").withIndex("by_order", (q) => q.lt("order", from)),
  ]) {
    for await (const m of part) {
      if (found.length >= count) return found;
      if (!m.skipped && m.order !== queue.onField && !queue.played.includes(m.order)) found.push(m);
    }
  }
  return found;
}

/** Names of accepted teams. Any other name could be unchecked text from the public form, so it stays out. */
export async function teamNames(ctx: Ctx, matches: (Doc<"invMatches"> | null)[]): Promise<Map<number, string>> {
  const numbers = [...new Set(matches.flatMap((m) => (m ? teamsIn(m) : [])))];
  const rows = await Promise.all(numbers.map(async (n) => {
    const teams = await ctx.db.query("invTeams").withIndex("by_number", (q) => q.eq("number", n)).take(5);
    return [n, teams.find((t) => t.status === "accepted")?.name ?? ""] as const;
  }));
  return new Map(rows);
}

/** Teams that now have a match. */
export async function takeOffReadyList(ctx: MutationCtx, numbers: number[]): Promise<void> {
  for (const n of numbers) {
    const team = await ctx.db.query("invTeams").withIndex("by_number", (q) => q.eq("number", n)).unique();
    if (team?.readyAt !== undefined) await ctx.db.patch("invTeams", team._id, { readyAt: undefined });
  }
}

const vTeam = v.object({ n: v.number(), name: v.string(), here: v.boolean() });
/** Always three places a side. Null is an empty place. */
const vSide = v.array(v.union(v.null(), vTeam));
const vMatch = v.object({ order: v.number(), label: v.string(), red: vSide, blue: vSide });

export const state = query({
  args: {},
  returns: v.object({
    version: v.number(), finished: v.boolean(), hasMatches: v.boolean(), canUndo: v.boolean(),
    onField: v.union(v.null(), vMatch), queuing: v.union(v.null(), vMatch), next: v.array(vMatch),
  }),
  handler: async (ctx) => {
    await requireQueuer(ctx);
    const queue = await getQueue(ctx);
    const [onField, queuing, next, first, lastStep] = await Promise.all([
      queue.onField === undefined ? null : matchAt(ctx, queue.onField),
      queue.queuing === undefined ? null : matchAt(ctx, queue.queuing),
      upcoming(ctx, queue, 3),
      ctx.db.query("invMatches").withIndex("by_order").first(),
      ctx.db.query("invQueueSteps").withIndex("by_version").first(),
    ]);
    const names = await teamNames(ctx, [onField, queuing, ...next]);
    const show = (m: Doc<"invMatches">) => {
      const team = (n: Place) => (n === null ? null : { n, name: names.get(n) ?? "", here: m.here.includes(n) });
      const { red, blue } = sidesOf(placesOf(m));
      return { order: m.order, label: m.label, red: red.map(team), blue: blue.map(team) };
    };
    return {
      version: queue.version, finished: queue.finished, hasMatches: first !== null, canUndo: lastStep !== null,
      onField: onField && show(onField), queuing: queuing && show(queuing), next: next.map(show),
    };
  },
});

/** Every match, for choosing where to jump. Load it only while someone is choosing. */
export const choices = query({
  args: {},
  returns: v.array(v.object({ order: v.number(), label: v.string(), skipped: v.boolean(), played: v.boolean() })),
  handler: async (ctx) => {
    await requireQueuer(ctx);
    const { played } = await getQueue(ctx);
    return (await allMatches(ctx)).map((m) => ({ order: m.order, label: m.label, skipped: m.skipped, played: played.includes(m.order) }));
  },
});

/** Accepted teams' numbers, which are the only ones a match may hold. */
export async function acceptedTeams(ctx: Ctx): Promise<Set<number>> {
  const teams = await ctx.db.query("invTeams").withIndex("by_status", (q) => q.eq("status", "accepted")).take(1000);
  return new Set(teams.map((t) => t.number));
}

const vMoved = v.object({ moved: v.boolean(), message: v.union(v.null(), v.string()), version: v.number() });
type Moved = { moved: boolean; message: string | null; version: number };

const newestStep = (ctx: Ctx) => ctx.db.query("invQueueSteps").withIndex("by_version").order("desc").first();

async function nameOf(ctx: Ctx, order: number | undefined): Promise<string | null> {
  const match = order === undefined ? null : await matchAt(ctx, order);
  return match && matchName(match.label);
}

/** Explain calmly why a tap from an out-of-date screen did nothing. */
async function stale(ctx: Ctx, queue: Queue, me: Staff): Promise<Moved> {
  const step = await newestStep(ctx);
  const queuing = await nameOf(ctx, queue.queuing);
  let message = "Someone else just changed the queue. Check what's queuing now, then tap again.";
  // An undo or a new match list raises the version without leaving a step.
  if (step?.version === queue.version && queuing) {
    const who = step.by === me._id ? "You" : "Someone else";
    const did = { call: `already called ${queuing}`, skip: `already skipped ahead to ${queuing}`, jump: `already jumped to ${queuing}` };
    message = `${who} ${did[step.action]}.`;
  }
  return { moved: false, message, version: queue.version };
}

async function setSkipped(ctx: MutationCtx, change: rules.Change["setSkipped"]) {
  const match = change && (await matchAt(ctx, change.order));
  if (match) await ctx.db.patch("invMatches", match._id, { skipped: change.skipped });
}

async function takeStep(
  ctx: MutationCtx, seen: number, action: rules.StepAction,
  rule: (queue: rules.QueueState, matches: rules.QueueMatch[]) => rules.Step,
): Promise<Moved> {
  const me = await requireQueuer(ctx);
  const queue = await getQueue(ctx);
  if (queue.version !== seen) return await stale(ctx, queue, me);
  const matches = (await allMatches(ctx)).map((m) => ({ order: m.order, skipped: m.skipped, played: queue.played.includes(m.order) }));
  const step = rule(queue, matches);
  if (!step.ok) return { moved: false, message: step.message, version: queue.version };

  await setSkipped(ctx, step.setSkipped);
  await ctx.db.insert("invQueueSteps", {
    version: queue.version + 1, action, by: me._id, at: Date.now(),
    before: { onField: queue.onField, queuing: queue.queuing, finished: queue.finished },
    ...(step.setSkipped ? { skippedOrder: step.setSkipped.order } : {}),
  });
  const version = await saveQueue(ctx, step.after);
  const tooOld = await ctx.db.query("invQueueSteps").withIndex("by_version", (q) => q.lte("version", version - MAX_STEPS)).take(50);
  for (const old of tooOld) await ctx.db.delete("invQueueSteps", old._id);

  const now = await nameOf(ctx, step.after.queuing);
  if (action === "skip") await logHistory(ctx, me, "Skipped a match", (await nameOf(ctx, queue.queuing)) ?? undefined);
  else if (action === "jump") await logHistory(ctx, me, "Jumped to a match", now ?? undefined);
  else if (now) await logHistory(ctx, me, "Called a match to queue", now);
  else await logHistory(ctx, me, step.after.finished ? "Finished the last match" : "Sent the last match to the field");
  return { moved: true, message: null, version };
}

export const callNext = mutation({
  args: { version: v.number() },
  returns: vMoved,
  handler: async (ctx, { version }) => await takeStep(ctx, version, "call", rules.callNext),
});

export const skip = mutation({
  args: { version: v.number() },
  returns: vMoved,
  handler: async (ctx, { version }) => await takeStep(ctx, version, "skip", rules.skip),
});

export const jump = mutation({
  args: { version: v.number(), to: v.number() },
  returns: vMoved,
  handler: async (ctx, { version, to }) => await takeStep(ctx, version, "jump", (q, m) => rules.jump(q, m, to)),
});

export const undo = mutation({
  args: { version: v.number() },
  returns: vMoved,
  handler: async (ctx, { version: seen }) => {
    const me = await requireQueuer(ctx);
    const queue = await getQueue(ctx);
    if (queue.version !== seen) return await stale(ctx, queue, me);
    const step = await newestStep(ctx);
    if (!step) return { moved: false, message: "There's nothing to undo.", version: queue.version };
    const change = rules.undoOf(step);
    await setSkipped(ctx, change.setSkipped);
    await ctx.db.delete("invQueueSteps", step._id);
    const version = await saveQueue(ctx, change.after);
    await logHistory(ctx, me, "Undid the last queue step", (await nameOf(ctx, change.after.queuing)) ?? undefined);
    return { moved: true, message: null, version };
  },
});

/** Says what is true rather than flipping it, so a double tap is harmless. Doesn't change the queue's version. */
export const setHere = mutation({
  args: { matchOrder: v.number(), team: v.number(), here: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { matchOrder, team, here }) => {
    await requireQueuer(ctx);
    const match = await matchAt(ctx, matchOrder);
    if (!match || !teamsIn(match).includes(team)) fail("NOT_FOUND", "That team isn't in this match any more.");
    if (match.here.includes(team) !== here) {
      await ctx.db.patch("invMatches", match._id, { here: here ? [...match.here, team] : match.here.filter((n) => n !== team) });
    }
    return null;
  },
});

/**
 * Put another team in one place of the match that's queuing, or leave the place empty. Robots break in the queue.
 * It gives the queue a new version, so a tap from a screen showing the old line-up does nothing.
 */
export const changePlace = mutation({
  args: { version: v.number(), matchOrder: v.number(), /** 0 to 5: red, then blue. */ place: v.number(), team: v.union(v.number(), v.null()) },
  returns: vMoved,
  handler: async (ctx, { version: seen, matchOrder, place, team }) => {
    const me = await requireQueuer(ctx);
    const queue = await getQueue(ctx);
    if (queue.version !== seen) return await stale(ctx, queue, me);
    const match = await matchAt(ctx, matchOrder);
    if (!match || queue.queuing !== matchOrder) fail("CONFLICT", "That match isn't queuing any more, so its teams can't change here.");
    // Someone jumped back to it. Its first line-up is what those teams played.
    if (queue.played.includes(matchOrder)) fail("CONFLICT", `${matchName(match.label)} was already played, so its teams can't change.`);
    const where = PLACES[place];
    if (where === undefined) fail("INVALID", "Choose one of the six places.");
    const places = placesOf(match);
    const before = places[place] ?? null;
    if (before === team) return { moved: false, message: null, version: queue.version };
    places[place] = team;
    const sides = sidesOf(places);
    const problems = checkMatch({ label: match.label, ...sides }, await acceptedTeams(ctx));
    if (problems.length > 0) fail("INVALID", problems.join(" "));
    await ctx.db.patch("invMatches", match._id, { ...sides, here: match.here.filter((n) => n !== before && n !== team) });
    if (team !== null) await takeOffReadyList(ctx, [team]);
    const version = await saveQueue(ctx, queue);
    const change = team === null ? `${where}: ${before} out` : before === null ? `${where}: ${team} in` : `${where}: ${before} out, ${team} in`;
    await logHistory(ctx, me, "Changed a team in the queue", `${matchName(match.label)}. ${change}`);
    return { moved: true, message: null, version };
  },
});
