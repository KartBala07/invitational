/** The ready list: first come, first served, and the fewest matches played goes first. Any staff. No contact details. */
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireQueuer } from "./access";
import { allMatches, getQueue, saveQueue, takeOffReadyList } from "./invQueue";
import { fail } from "./invLib/errors";
import { logHistory } from "./invLib/history";
import { MAX_MATCHES, checkMatch, matchName, sidesOf } from "./invLib/matches";
import { busyTeams, byTurn, nextNumber, playedCounts, suggest, type Busy } from "./invLib/ready";

type Ctx = QueryCtx | MutationCtx;
const MAX_TEAMS = 500;

const isHere = (t: Doc<"invTeams">) => t.status === "accepted" && t.checkIn === "confirmed" && t.checkedOutAt === undefined;

/** Matches played by each team, worked out from the match list and the queue each time, so it can't drift. */
export async function matchesPlayed(ctx: Ctx): Promise<Map<number, number>> {
  return playedCounts(await allMatches(ctx), await getQueue(ctx));
}

const vBusy = v.union(v.null(), v.object({ where: v.union(v.literal("onField"), v.literal("queuing"), v.literal("coming")), label: v.string() }));

/** Every accepted team that hasn't left, with its turn: the ready list in order first, then the rest by number. */
export const state = query({
  args: {},
  returns: v.object({
    teams: v.array(v.object({
      number: v.number(), name: v.string(), isHere: v.boolean(), played: v.number(),
      /** When the team said it was ready. Null when it isn't on the list. */
      readyAt: v.union(v.null(), v.number()),
      busy: vBusy,
    })),
    /** Up to six teams for the next match, in turn. */
    suggested: v.array(v.number()),
    nextLabel: v.string(),
  }),
  handler: async (ctx) => {
    await requireQueuer(ctx);
    const [accepted, matches, queue] = await Promise.all([
      ctx.db.query("invTeams").withIndex("by_status", (q) => q.eq("status", "accepted")).take(MAX_TEAMS), allMatches(ctx), getQueue(ctx),
    ]);
    const played = playedCounts(matches, queue);
    const busy = busyTeams(matches, queue);
    // A team that has left can't be marked or chosen, so it isn't listed.
    const teams = accepted.filter((t) => t.checkedOutAt === undefined).map((t) => ({
      number: t.number, name: t.name, isHere: isHere(t), played: played.get(t.number) ?? 0,
      readyAt: isHere(t) ? t.readyAt ?? null : null, busy: busy.get(t.number) ?? null,
    }));
    const ready = teams.flatMap((t) => (t.readyAt === null ? [] : [{ ...t, readyAt: t.readyAt }]));
    return {
      teams: [...ready.sort(byTurn), ...teams.filter((t) => t.readyAt === null).sort((a, b) => a.number - b.number)],
      suggested: suggest(ready.map((t) => ({ ...t, busy: t.busy !== null }))),
      nextLabel: nextNumber(matches.map((m) => m.label)),
    };
  },
});

const findTeam = (ctx: Ctx, number: number) => ctx.db.query("invTeams").withIndex("by_number", (q) => q.eq("number", number)).unique();

/** Says what is true rather than flipping it, so a double tap is harmless and keeps the team's place in line. */
export const setReady = mutation({
  args: { teamNumber: v.number(), ready: v.boolean() },
  returns: v.null(),
  handler: async (ctx, { teamNumber, ready }) => {
    const me = await requireQueuer(ctx);
    const team = await findTeam(ctx, teamNumber);
    if (!team) fail("NOT_FOUND", "That team isn't on the list.");
    if (ready && team.status !== "accepted") fail("NOT_READY", `Team ${teamNumber} isn't accepted.`);
    if (ready && !isHere(team)) fail("NOT_READY", team.checkedOutAt === undefined ? `Check in Team ${teamNumber} first.` : `Team ${teamNumber} has checked out. Undo that on its page first.`);
    if ((team.readyAt !== undefined) === ready) return null;
    await ctx.db.patch("invTeams", team._id, { readyAt: ready ? Date.now() : undefined });
    await logHistory(ctx, me, ready ? "Marked a team ready to play" : "Took a team off the ready list", `Team ${teamNumber}`);
    return null;
  },
});

const PLACE: Record<Busy["where"], string> = { onField: "on the field in", queuing: "queuing in", coming: "already in" };

/**
 * Add a match at the end, made of teams on the ready list. They leave the list, so the same teams can't go into two matches:
 * whoever taps second changes nothing, and hears which teams are gone.
 */
export const makeMatch = mutation({
  args: { /** Six places, red then blue. Null is an empty place. */ teams: v.array(v.union(v.number(), v.null())) },
  returns: v.union(
    v.object({ status: v.literal("saved"), label: v.string() }),
    v.object({ status: v.literal("changed"), message: v.string(), gone: v.array(v.number()) }),
  ),
  handler: async (ctx, { teams }) => {
    const me = await requireQueuer(ctx);
    if (teams.length !== 6) fail("INVALID", "Send all six places: three red, then three blue.");
    const chosen = teams.filter((n) => n !== null);
    const matches = await allMatches(ctx);
    if (matches.length >= MAX_MATCHES) fail("INVALID", `The most you can save is ${MAX_MATCHES} matches.`);
    const label = nextNumber(matches.map((m) => m.label));
    const sides = sidesOf(teams);
    // The chosen teams count as accepted here. Just below, any that aren't ready are named instead.
    const problems = checkMatch({ label, ...sides }, new Set(chosen));
    if (problems.length > 0) fail("INVALID", problems.join(" "));

    const queue = await getQueue(ctx);
    const busy = busyTeams(matches, queue);
    const gone: number[] = [], why: string[] = [];
    for (const n of chosen) {
      const team = await findTeam(ctx, n);
      const now = busy.get(n);
      if (!now && team && isHere(team) && team.readyAt !== undefined) continue;
      gone.push(n);
      why.push(now ? `Team ${n} is ${PLACE[now.where]} ${matchName(now.label)}.` : `Team ${n} isn't on the ready list any more.`);
    }
    if (gone.length > 0) return { status: "changed" as const, message: `Nothing was saved. ${why.join(" ")}`, gone };

    await ctx.db.insert("invMatches", { order: matches.length + 1, label, ...sides, here: [], skipped: false });
    await takeOffReadyList(ctx, chosen);
    // No place moved, so a tap on Call next match from another phone still counts. But with a match to play, the day isn't over.
    if (queue.finished) await saveQueue(ctx, { ...queue, finished: false });
    await logHistory(ctx, me, "Made a match from the ready list", `${matchName(label)}: ${chosen.join(", ")}`);
    return { status: "saved" as const, label };
  },
});
