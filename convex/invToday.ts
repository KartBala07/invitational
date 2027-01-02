/** What needs someone right now, most pressing first. Names, counts and labels only. */
import { v, type Infer } from "convex/values";
import { query, type QueryCtx } from "./_generated/server";
import { requireQueuer } from "./access";
import { getEvent } from "./invEvent";
import { getQueue } from "./invQueue";
import { matchesPlayed } from "./invReady";
import { notStarted } from "./invLib/queue";
import { unfixedIssues, staffNames } from "./invIssues";
import { dayZero, delayMinutes, delaySentence, isOnDay, projectDay, trustedNow } from "./invLib/schedule";
import { HOUR, MINUTE } from "./invLib/time";
import { getBlocks } from "./invSchedule";
import { filledShifts } from "./invVolunteers";

const SOON = 2 * HOUR;
const TV_QUIET = 2 * MINUTE;
const MAX_CHECK_INS = 100;
const MAX_TEAMS = 500;
const MAX_URGENT_ROWS = 10;

const vItem = v.object({
  key: v.string(),
  /** What's wrong, in words. */
  text: v.string(),
  note: v.union(v.string(), v.null()),
  /** The page where you fix it. */
  page: v.union(v.literal("issues"), v.literal("teams"), v.literal("volunteers"), v.literal("schedule"), v.literal("tvs"), v.literal("queue")),
  /** False when someone is already dealing with it. */
  attention: v.boolean(),
});
type Item = Infer<typeof vItem>;

/** "9981, 9982 and 3 more" */
function some(values: (string | number)[], show = 6): string {
  const rest = values.length - show;
  return rest > 0 ? `${values.slice(0, show).join(", ")} and ${rest} more` : values.join(", ");
}
const people = (n: number) => `${n} more ${n === 1 ? "person" : "people"}`;

async function checkIns(ctx: QueryCtx, status: "waiting" | "needsLook") {
  const rows = await ctx.db.query("invCheckIns").withIndex("by_status", (q) => q.eq("status", status)).take(MAX_CHECK_INS);
  return { count: rows.length === MAX_CHECK_INS ? `${MAX_CHECK_INS} or more` : String(rows.length), one: rows.length === 1, teams: [...new Set(rows.map((r) => r.teamNumber))] };
}

const vSlot = v.union(v.null(), v.object({ title: v.string(), start: v.number(), end: v.number() }));

/** Null until the event is set up. */
export const get = query({
  args: { now: v.number() },
  returns: v.union(v.null(), v.object({
    timeZone: v.string(), isEventDay: v.boolean(), date: v.string(), sentence: v.string(),
    items: v.array(vItem), running: vSlot, next: vSlot,
  })),
  handler: async (ctx, args) => {
    const me = await requireQueuer(ctx);
    const event = await getEvent(ctx);
    if (!event) return null;
    const now = trustedNow(args.now, Date.now());
    const zero = dayZero(event);
    const isEventDay = isOnDay(zero, now);
    const items: Item[] = [];
    const add = (key: string, text: string, note: string | null, page: Item["page"], attention = true) => items.push({ key, text, note, page, attention });

    const nameOf = staffNames(ctx);
    const urgent = (await unfixedIssues(ctx)).filter((i) => i.urgent);
    for (const i of urgent.slice(0, MAX_URGENT_ROWS)) {
      const status = i.status === "working" ? `${(await nameOf(i.ownerId)) ?? "Someone"} is on it` : "Nobody is on it yet";
      add(i._id, `Urgent: ${i.title}`, i.place ? `${i.place}. ${status}` : status, "issues", i.status === "open");
    }
    if (urgent.length > MAX_URGENT_ROWS) add("urgent-more", `${urgent.length - MAX_URGENT_ROWS} more urgent issues`, null, "issues");

    const blocks = await getBlocks(ctx);
    const day = projectDay(blocks, zero, now);
    const delayMin = delayMinutes(blocks, zero, now);
    if (isEventDay) {
      for (const b of day) {
        if (b.missesMustEndBy > 0) {
          add(b._id, `${b.title} will miss its must-end time`, `By ${b.missesMustEndBy} ${b.missesMustEndBy === 1 ? "minute" : "minutes"} at this pace`, "schedule");
        }
      }
      if (delayMin > 0) add("behind", `The day is ${delaySentence(delayMin)}`, null, "schedule");
    }

    const waiting = await checkIns(ctx, "waiting");
    if (waiting.teams.length > 0) add("waiting", `${waiting.count} ${waiting.one ? "check-in" : "check-ins"} to confirm`, `Team ${some(waiting.teams)}`, "teams");
    const look = await checkIns(ctx, "needsLook");
    if (look.teams.length > 0) add("needs-look", `${look.count} ${look.one ? "check-in needs" : "check-ins need"} a look`, `Team number entered: ${some(look.teams)}`, "teams");

    // Once the day is over, an empty shift or a team that never came doesn't need anyone.
    const over = day.length > 0 && day.every((b) => b.state === "done" || b.state === "skipped");
    for (const s of over ? [] : await filledShifts(ctx)) {
      const startsIn = zero + s.startMin * MINUTE - now;
      if (s.missing > 0 && startsIn <= SOON && now < zero + s.endMin * MINUTE) {
        const when = startsIn <= 0 ? "Running now" : `Starts in ${Math.ceil(startsIn / MINUTE)} min`;
        add(s._id, `${s.title} needs ${people(s.missing)}`, s.place ? `${when}. ${s.place}` : when, "volunteers");
      }
    }

    const opens = Math.min(...day.map((b) => Math.min(b.expectedStart, zero + b.plannedStartMin * MINUTE))) - SOON;
    if (isEventDay && !over && (day.length === 0 || now >= opens)) {
      const accepted = await ctx.db.query("invTeams").withIndex("by_status", (q) => q.eq("status", "accepted")).take(MAX_TEAMS);
      const missing = accepted.filter((t) => t.checkIn === "none").map((t) => t.number).sort((a, b) => a - b);
      if (missing.length > 0) add("not-here", `${missing.length} ${missing.length === 1 ? "team hasn't" : "teams haven't"} checked in`, `Team ${some(missing)}`, "teams");
    }

    // The goal of the day: every team plays at least once.
    const queue = await getQueue(ctx);
    if (!over && now < event.endsAt && (!notStarted(queue) || queue.played.length > 0)) {
      const played = await matchesPlayed(ctx);
      const accepted = await ctx.db.query("invTeams").withIndex("by_status", (q) => q.eq("status", "accepted")).take(MAX_TEAMS);
      const none = accepted.filter((t) => !played.has(t.number) && t.checkedOutAt === undefined).map((t) => t.number).sort((a, b) => a - b);
      if (none.length > 0) add("not-played", `${none.length} ${none.length === 1 ? "team hasn't" : "teams haven't"} played yet`, `Team ${some(none, 12)}`, "queue");
    }

    if (me.role !== "queuer") {
      const most = event.mostPeople;
      if (most !== undefined && !over) {
        const here = await ctx.db.query("invTeams").withIndex("by_status", (q) => q.eq("status", "accepted")).take(MAX_TEAMS);
        const big = here.filter((t) => t.checkIn === "confirmed" && t.checkedOutAt === undefined && (t.headcount ?? 0) > most).sort((a, b) => a.number - b.number);
        if (big.length > 0) add("too-many", `${big.length} ${big.length === 1 ? "team has" : "teams have"} more than ${most} people`, some(big.map((t) => `Team ${t.number} has ${t.headcount}`)), "teams");
      }
      const tvs = await ctx.db.query("invTvs").order("desc").take(100);
      for (const tv of tvs) {
        if (tv.revokedAt === undefined && tv.expiresAt > now && (tv.lastSeenAt ?? tv.approvedAt) < now - TV_QUIET) {
          add(tv._id, `The TV "${tv.name}" stopped updating`, "Check that it's on and connected to the internet", "tvs");
        }
      }
    }

    const slot = (state: "running" | "next") => {
      const b = day.find((x) => x.state === state);
      return b ? { title: b.title, start: b.expectedStart, end: b.expectedEnd } : null;
    };
    return { timeZone: event.timeZone, isEventDay, date: event.date, sentence: delaySentence(delayMin), items, running: slot("running"), next: slot("next") };
  },
});
