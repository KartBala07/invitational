/** The made-up event for showing the app. An owner loads it by hand, and only into an empty app. */
import { v } from "convex/values";
import type { Doc, TableNames } from "./_generated/dataModel";
import { internal } from "./_generated/api";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireOwner } from "./access";
import { ensureEvent, getEvent, moveEvent } from "./invEvent";
import { getQueue, saveQueue } from "./invQueue";
import { fail } from "./invLib/errors";
import { encryptField, encryptionReady, newCryptoId } from "./invLib/fieldCrypto";
import { logHistory } from "./invLib/history";
import { DAY, MINUTE, offsetMinutes, zonedTime } from "./invLib/time";

// Every team number is 9980 to 9999, every phone 555-01xx, every email example.com.
const TEAMS = [
  "Peel Drivers", "Squeaky Gears", "Marmalade Machine", "Zest Intentions", "Pulp Friction", "Lime Warp", "Tangerine Tornado",
  "Rind Over Matter", "The Juice Boxes", "Seedy Circuits", "Grapefruit Gravity", "Clementime", "Kumquat Crew", "Sour Power Tools",
  "Pomelo Pilots", "Citrus Got Real", "Yuzu Later", "Lemon Aiders", "Orange You Ready", "Satsuma Wrestlers",
];
const FIRST_TEAM = 9980;
const ACCEPTED = 16;
const OTHER_STATUSES = ["requested", "requested", "waitlisted", "withdrawn"] as const;
const FIRST_NAMES = [
  "Avery", "Blake", "Casey", "Devon", "Emery", "Finley", "Gray", "Harper", "Indigo", "Jules", "Kendall", "Lane",
  "Morgan", "Nico", "Oakley", "Parker", "Quinn", "Reese", "Sage", "Tatum", "Uma", "Val", "Wren", "Yael",
];
const MATCHES = 24;

/** 24 matches, each of the 16 teams in exactly 9, and nobody twice in one. */
export function demoMatches(): { red: number[]; blue: number[] }[] {
  return Array.from({ length: MATCHES }, (_, m) => {
    // Walk the teams in order. Every 8 matches, change the step so teams meet new ones.
    // An odd step visits all 16 before repeating, so six in a row always differ.
    const step = [1, 3, 5][Math.floor(m / 8)]!;
    const six = Array.from({ length: 6 }, (_, i) => FIRST_TEAM + (((m * 6 + i) * step) % ACCEPTED));
    return { red: [six[0]!, six[2]!, six[4]!], blue: [six[1]!, six[3]!, six[5]!] };
  });
}

const DAY_PLAN: { title: string; lengthMin: number; shortestMin: number; mustEnd?: boolean }[] = [
  { title: "Doors open and team check-in", lengthMin: 45, shortestMin: 30 },
  { title: "Drivers' meeting", lengthMin: 20, shortestMin: 10 },
  { title: "Practice matches", lengthMin: 55, shortestMin: 20 },
  { title: "Matches 1 to 12", lengthMin: 90, shortestMin: 80 },
  { title: "Lunch", lengthMin: 45, shortestMin: 30 },
  { title: "Matches 13 to 24", lengthMin: 90, shortestMin: 80 },
  { title: "Alliance selection", lengthMin: 20, shortestMin: 15 },
  { title: "Playoffs", lengthMin: 90, shortestMin: 75 },
  { title: "Awards and clean-up", lengthMin: 45, shortestMin: 20, mustEnd: true },
];
const PLAN_LENGTH = DAY_PLAN.reduce((sum, b) => sum + b.lengthMin, 0);

/** How far into the plan "now" is: 30 minutes into the first matches, which is when match 4 plays. */
const NOW_IN_PLAN = 150;
const LAST_MINUTE = 24 * 60;

/** Turns a minute of the plan into a minute of today. Late at night or early in the morning the rest of the plan is squeezed to fit. */
function demoClock(nowMin: number): (planMin: number) => number {
  const anchor = Math.floor(nowMin / 5) * 5;
  const before = Math.min(1, anchor / NOW_IN_PLAN);
  const after = Math.min(1, (LAST_MINUTE - anchor) / (PLAN_LENGTH - NOW_IN_PLAN));
  return (planMin) => Math.round(anchor + (planMin - NOW_IN_PLAN) * (planMin < NOW_IN_PLAN ? before : after));
}

/** A full day placed so that `nowMin` falls in the first matches, and inside one local day, whatever the time is. */
export function demoBlocks(nowMin: number) {
  const clock = demoClock(nowMin);
  let planned = 0;
  const edges = [0, ...DAY_PLAN.map((b) => (planned += b.lengthMin))].map(clock);
  // Every block lasts at least a minute, even at midnight.
  for (let i = 1; i < edges.length; i++) edges[i] = Math.max(edges[i]!, edges[i - 1]! + 1);
  for (let i = edges.length - 1, latest = LAST_MINUTE; i >= 0; i--, latest = edges[i + 1]! - 1) edges[i] = Math.min(edges[i]!, latest);
  return DAY_PLAN.map(({ mustEnd, ...block }, i) => {
    const lengthMin = edges[i + 1]! - edges[i]!;
    return {
      ...block, plannedStartMin: edges[i]!, lengthMin,
      shortestMin: Math.max(1, Math.floor((block.shortestMin * lengthMin) / block.lengthMin)),
      ...(mustEnd ? { mustEndMin: edges[i + 1]! } : {}),
    };
  });
}

const EVENT_DATA = [
  // Ways in from outside go first, so nothing new arrives while the rest is removed.
  "invCheckInCodes", "invTeamLinks", "invCheckIns", "invContacts", "invTeams", "invMatches", "invQueueSteps",
  "invBlocks", "invIssueEvents", "invIssues", "invAnnouncements", "invShifts",
] as const satisfies TableNames[];

async function isEmpty(ctx: QueryCtx | MutationCtx): Promise<boolean> {
  const tables = ["invTeams", "invMatches", "invBlocks", "invIssues", "invShifts", "invCheckIns", "invAnnouncements", "invContacts"] as const;
  for (const table of tables) if (await ctx.db.query(table).first()) return false;
  return true;
}

export const state = query({
  args: {},
  returns: v.object({ isDemo: v.boolean(), canLoad: v.boolean() }),
  handler: async (ctx) => {
    await requireOwner(ctx);
    return { isDemo: (await getEvent(ctx))?.isDemo ?? false, canLoad: await isEmpty(ctx) };
  },
});

async function addContact(ctx: MutationCtx, n: number, source: Doc<"invContacts">["source"], teamId?: Doc<"invTeams">["_id"]) {
  const cryptoId = newCryptoId();
  const seal = (field: string, plain: string) => encryptField(plain, { table: "invContacts", cryptoId, field });
  const first = FIRST_NAMES[n % FIRST_NAMES.length]!;
  return await ctx.db.insert("invContacts", {
    source, cryptoId, createdAt: Date.now(), ...(teamId ? { teamId } : {}),
    nameEnc: await seal("name", `${first} Example`),
    emailEnc: await seal("email", `${first.toLowerCase()}@example.com`),
    phoneEnc: await seal("phone", `555-01${String(n).padStart(2, "0")}`),
  });
}

export const load = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const by = await requireOwner(ctx);
    if (!(await isEmpty(ctx))) fail("CONFLICT", "The demo only loads into an empty app, and this one has event information in it.");
    if (!encryptionReady()) fail("NOT_READY", "The demo can't load yet: the encryption key (DATA_KEY) isn't set up.");
    const now = Date.now();
    const event = await ensureEvent(ctx);
    const local = now + offsetMinutes(now, event.timeZone) * MINUTE;
    const date = new Date(local).toISOString().slice(0, 10);
    const nowMin = Math.floor((local % DAY) / MINUTE);
    await moveEvent(ctx, event, date, event.timeZone);
    await ctx.db.patch("invEvent", event._id, { isDemo: true, teamCap: Math.max(event.teamCap, TEAMS.length) });

    for (const [i, name] of TEAMS.entries()) {
      // 0 to 8: met by staff. 9 to 11: checked in by phone. 12 to 15: not here yet.
      const checkIn = i < 9 ? "confirmed" : i < 12 ? "phone" : "none";
      const checkedInAt = now - Math.max(3, 40 - i * 3) * MINUTE;
      const number = FIRST_TEAM + i;
      const teamId = await ctx.db.insert("invTeams", {
        number, name, status: i < ACCEPTED ? "accepted" : OTHER_STATUSES[i - ACCEPTED]!, requestedAt: now - (30 - i) * DAY,
        headcount: 12 + ((i * 7) % 20), feeReceived: i < 13, formsReceived: i < 11, checkIn,
        ...(i < ACCEPTED - 1 ? { pit: `${"ABCD"[Math.floor(i / 4)]}${(i % 4) + 1}` } : {}),
        ...(checkIn === "confirmed" ? { checkedInAt } : {}),
        ...(i === 3 ? { needs: "A pit near a power outlet" } : i === 7 ? { needs: "Step-free route to the field" } : {}),
      });
      await addContact(ctx, i, "registration", teamId);
      // The last one isn't an accepted team, so someone has to look at it.
      const needsLook = i === ACCEPTED;
      if (checkIn === "phone" || needsLook) {
        await ctx.db.insert("invCheckIns", {
          teamNumber: number, teamId, headcount: 10 + i, status: needsLook ? "needsLook" : "waiting", submittedAt: checkedInAt,
          submitKey: newCryptoId(), contactId: await addContact(ctx, i + (needsLook ? 7 : 11), "checkin"),
          ...(i === 10 ? { needs: "We're missing a battery charger" } : {}),
        });
      }
    }

    const matches = demoMatches();
    for (const [i, m] of matches.entries()) {
      // Match 4 is on the field and 5 is queuing, with two of its teams still missing.
      const here = i < 4 ? [...m.red, ...m.blue] : i === 4 ? [...m.red, ...m.blue].filter((n) => n < FIRST_TEAM + 12).slice(0, 4) : [];
      await ctx.db.insert("invMatches", { order: i + 1, label: String(i + 1), ...m, here, skipped: false });
    }
    await playTo(ctx, by._id, 4, 7);

    const blocks = demoBlocks(nowMin);
    const at = (min: number) => Math.min(now, zonedTime(date, min, event.timeZone));
    for (const [i, b] of blocks.entries()) {
      const late = i < 2 ? 0 : Math.min(6, Math.max(0, Math.floor((nowMin - blocks[3]!.plannedStartMin) / 2))); // so the page has something to say about running behind
      const start = b.plannedStartMin + late;
      const end = start + b.lengthMin;
      await ctx.db.insert("invBlocks", {
        ...b,
        ...(start <= nowMin ? { startedAt: at(start) } : {}),
        ...(end <= nowMin ? { doneAt: at(end) } : {}),
      });
    }

    const issues = [
      { title: "Scoring tablet won't charge", place: "Field", urgent: true, status: "open" },
      { title: "Pit B3 has no power", place: "Pits", urgent: false, status: "working" },
      { title: "More water for the volunteer table", place: "Lobby", urgent: false, status: "open" },
      { title: "Side door was locked", place: "Loading dock", urgent: false, status: "fixed" },
    ] as const;
    for (const [i, issue] of issues.entries()) {
      const createdAt = now - (i * 12 + 4) * MINUTE;
      const handled = issue.status !== "open";
      const updatedAt = handled ? createdAt + 3 * MINUTE : createdAt;
      const issueId = await ctx.db.insert("invIssues", { ...issue, reportedBy: by._id, createdAt, updatedAt, ...(handled ? { ownerId: by._id } : {}) });
      await ctx.db.insert("invIssueEvents", { issueId, by: by._id, at: createdAt, change: "Reported" });
      if (handled) await ctx.db.insert("invIssueEvents", { issueId, by: by._id, at: updatedAt, change: issue.status === "fixed" ? "Fixed" : "Someone's on it" });
    }

    const clock = demoClock(nowMin);
    const shifts = [
      { title: "Check-in desk", place: "Lobby", from: 0, length: 120, needed: 2, people: [by._id] },
      { title: "Queuing", place: "Field entrance", from: 120, length: 150, needed: 2, people: [] },
      { title: "Field reset", place: "Field", from: 120, length: 150, needed: 4, people: [by._id] },
      { title: "Clean-up", from: 455, length: 45, needed: 6, people: [] },
    ];
    for (const { from, length, ...shift } of shifts) {
      await ctx.db.insert("invShifts", { ...shift, startMin: Math.max(0, clock(from)), endMin: Math.max(clock(from) + 1, clock(from + length)) });
    }

    const announcements = [
      { text: "Volunteers: meet at the lobby table ten minutes before your shift.", audience: "staff", urgent: false, ago: 50 },
      { text: "Teams: please keep the aisles in the pits clear.", audience: "teams", urgent: false, ago: 25 },
      { text: "Welcome to the Citrus Invitational! Lunch is in the courtyard.", audience: "everyone", urgent: false, ago: 5, tvUntil: now + 60 * MINUTE },
    ] as const;
    for (const { ago, ...rest } of announcements) {
      await ctx.db.insert("invAnnouncements", { ...rest, createdBy: by._id, createdAt: now - ago * MINUTE });
    }
    await logHistory(ctx, by, "Loaded the demo event");
    return null;
  },
});

/** Keep the version going up, so a tap from a page opened before this can't match the new queue. */
/** Put the queue at a match as if every match before it had been called, so the list and Undo make sense. */
async function playTo(ctx: MutationCtx, by: Doc<"invUsers">["_id"], onField: number, minutesEach: number): Promise<void> {
  const { version } = await getQueue(ctx);
  for (let n = 0; n <= onField; n++) {
    const before = { finished: false, ...(n > 1 ? { onField: n - 1 } : {}), ...(n > 0 ? { queuing: n } : {}) };
    await ctx.db.insert("invQueueSteps", { version: version + 1 + n, action: "call", by, at: Date.now() - (onField - n) * minutesEach * MINUTE, before });
  }
  await saveQueue(ctx, { onField, queuing: onField + 1, finished: false }, version + 1 + onField);
}

const ROWS_PER_RUN = 1000;

/** Remove up to ROWS_PER_RUN rows. True when nothing is left. */
async function clearSome(ctx: MutationCtx): Promise<boolean> {
  let left = ROWS_PER_RUN;
  for (const table of EVENT_DATA) {
    const rows = await ctx.db.query(table).take(left);
    for (const row of rows) await ctx.db.delete(table, row._id);
    left -= rows.length;
    if (left === 0) return false;
  }
  return true;
}

async function clearAndContinue(ctx: MutationCtx, eventId: Doc<"invEvent">["_id"]): Promise<void> {
  if (await clearSome(ctx)) {
    await saveQueue(ctx, { finished: false });
    await ctx.db.patch("invEvent", eventId, { isDemo: false });
  } else {
    await ctx.scheduler.runAfter(0, internal.invDemo.clearMore, {});
  }
}

export const CLEAR_WORDS = "clear demo";

/** Staff accounts, paired TVs, settings and history stay. */
export const clear = mutation({
  args: { confirm: v.string() },
  returns: v.null(),
  handler: async (ctx, { confirm }) => {
    const by = await requireOwner(ctx);
    const event = await getEvent(ctx);
    if (!event?.isDemo) fail("CONFLICT", "This isn't the demo event, so there's nothing to clear.");
    if (confirm.slice(0, 50).trim().toLowerCase() !== CLEAR_WORDS) fail("INVALID", `Type "${CLEAR_WORDS}" to confirm.`);
    await logHistory(ctx, by, "Cleared the demo event");
    await clearAndContinue(ctx, event._id);
    return null;
  },
});

export const clearMore = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const event = await getEvent(ctx);
    // Stop if another run finished: what is here now is real.
    if (event?.isDemo) await clearAndContinue(ctx, event._id);
    return null;
  },
});
