import { afterEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { CLEAR_WORDS, DEMO_MATCHES, demoBlocks } from "../../convex/invDemo";
import { getEvent } from "../../convex/invEvent";
import { teamsIn } from "../../convex/invLib/matches";
import { decryptField } from "../../convex/invLib/fieldCrypto";
import { setupWithEvent, staff, type T } from "./setup";

afterEach(() => { vi.useRealTimers(); });
const TABLES = ["invTeams", "invContacts", "invCheckIns", "invCheckInCodes", "invTeamLinks", "invMatches", "invQueueSteps", "invBlocks", "invIssues", "invIssueEvents", "invAnnouncements", "invShifts"] as const;
const count = (t: T) => t.run(async (ctx) => {
  let n = 0;
  for (const table of TABLES) n += (await ctx.db.query(table).collect()).length;
  return n;
});
async function loaded() {
  const t = await setupWithEvent();
  const owner = await staff(t, "owner");
  await owner.as.mutation(api.invDemo.load, {});
  return { t, owner };
}

test("only owners can load, clear or ask about the demo", async () => {
  const t = await setupWithEvent();
  const organizer = await staff(t, "organizer"), queuer = await staff(t, "queuer");
  for (const [who, error] of [[t, /NOT_SIGNED_IN/], [queuer.as, /NOT_ALLOWED/], [organizer.as, /NOT_ALLOWED/]] as const) {
    await expect(who.mutation(api.invDemo.load, {})).rejects.toThrow(error);
    await expect(who.mutation(api.invDemo.clear, { confirm: CLEAR_WORDS })).rejects.toThrow(error);
    await expect(who.query(api.invDemo.state, {})).rejects.toThrow(error);
  }
  expect(await count(t)).toBe(0);
});

test("loading needs an empty app, whatever kind of thing is in it", async () => {
  const fill: ((t: T, by: Awaited<ReturnType<typeof staff>>["id"]) => Promise<unknown>)[] = [
    (t) => t.run((ctx) => ctx.db.insert("invTeams", { number: 9980, name: "T", status: "requested", requestedAt: 0, feeReceived: false, formsReceived: false, checkIn: "none" })),
    (t) => t.run((ctx) => ctx.db.insert("invMatches", { order: 1, label: "1", red: [], blue: [], here: [], skipped: false })),
    (t) => t.run((ctx) => ctx.db.insert("invBlocks", { title: "B", plannedStartMin: 0, lengthMin: 1, shortestMin: 1 })),
    (t, by) => t.run((ctx) => ctx.db.insert("invIssues", { title: "I", urgent: false, status: "fixed", reportedBy: by, createdAt: 0, updatedAt: 0 })),
    (t) => t.run((ctx) => ctx.db.insert("invShifts", { title: "S", startMin: 0, endMin: 1, needed: 1, people: [] })),
    (t) => t.run((ctx) => ctx.db.insert("invCheckIns", { teamNumber: 9980, headcount: 1, status: "dismissed", submittedAt: 0, submitKey: "k" })),
    (t, by) => t.run((ctx) => ctx.db.insert("invAnnouncements", { text: "A", audience: "staff", urgent: false, createdBy: by, createdAt: 0, removedAt: 1 })),
  ];
  for (const add of fill) {
    const t = await setupWithEvent();
    const owner = await staff(t, "owner");
    await add(t, owner.id);
    expect(await owner.as.query(api.invDemo.state, {})).toEqual({ isDemo: false, canLoad: false });
    await expect(owner.as.mutation(api.invDemo.load, {})).rejects.toThrow(/empty app/);
    expect(await count(t)).toBe(1);
  }
});

test("two taps load it once", async () => {
  const t = await setupWithEvent();
  const owner = await staff(t, "owner");
  const results = await Promise.allSettled([1, 2].map(() => owner.as.mutation(api.invDemo.load, {})));
  expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
  expect(await t.run(async (ctx) => (await ctx.db.query("invTeams").collect()).length)).toBe(15);
});

test("without the encryption key nothing is loaded", async () => {
  const t = await setupWithEvent();
  const owner = await staff(t, "owner");
  delete process.env.DATA_KEY;
  await expect(owner.as.mutation(api.invDemo.load, {})).rejects.toThrow(/DATA_KEY/);
  expect(await count(t)).toBe(0);
});

test("everyone in it is made up, and contacts are encrypted", async () => {
  const { t } = await loaded();
  await t.run(async (ctx) => {
    const contacts = await ctx.db.query("invContacts").collect();
    expect(contacts).toHaveLength(17);
    for (const c of contacts) {
      const read = (field: "name" | "email" | "phone") => decryptField(c[`${field}Enc`]!, { table: "invContacts", cryptoId: c.cryptoId, field });
      expect(await read("phone")).toMatch(/^555-01\d\d$/);
      expect(await read("email")).toMatch(/^[a-z]+@example\.com$/);
      expect(await read("name")).toMatch(/^[A-Z][a-z]+ Example$/);
    }
    const teams = await ctx.db.query("invTeams").collect();
    expect(teams.map((x) => x.number)).toEqual(Array.from({ length: 15 }, (_, i) => 9980 + i));
    expect(new Set(teams.map((x) => x.name)).size).toBe(15);
    const all = [];
    for (const table of TABLES) all.push(...(await ctx.db.query(table).collect()));
    const text = JSON.stringify(all);
    expect(text).not.toMatch(/555-|@|Example"/);
    for (const c of await ctx.db.query("invCheckIns").collect()) expect(c.teamNumber >= 9980 && c.teamNumber <= 9999).toBe(true);
  });
});

test("it is a believable day, happening now", async () => {
  const { t, owner } = await loaded();
  await t.run(async (ctx) => {
    const e = (await getEvent(ctx))!;
    expect(e.isDemo).toBe(true);
    expect(e.startsAt <= Date.now() && Date.now() < e.endsAt).toBe(true);
    const teams = await ctx.db.query("invTeams").collect();
    const accepted = new Set(teams.filter((x) => x.status === "accepted").map((x) => x.number));
    // 12 accepted, and one of them cancelled late.
    expect([accepted.size, teams.filter((x) => x.status === "withdrawn").length]).toEqual([11, 1]);
    for (const x of teams) expect(x.headcount! >= 4 && x.headcount! <= 9).toBe(true);
    expect([Math.min(...teams.map((x) => x.headcount!)), Math.max(...teams.map((x) => x.headcount!))]).toEqual([4, 9]);
    expect(new Set(teams.map((x) => x.status)).size).toBe(4);
    const matches = await ctx.db.query("invMatches").withIndex("by_order").collect();
    expect(matches.map((m) => m.order)).toEqual(Array.from({ length: 7 }, (_, i) => i + 1));
    for (const m of matches) for (const n of teamsIn(m)) expect(accepted.has(n)).toBe(true);
    const checkIns = await ctx.db.query("invCheckIns").collect();
    expect(checkIns.map((c) => c.status).sort()).toEqual(["needsLook", "waiting"]);
    const blocks = await ctx.db.query("invBlocks").collect();
    for (const b of blocks) expect((b.startedAt ?? 0) <= Date.now() && (b.doneAt ?? 0) <= Date.now()).toBe(true);
    expect(blocks.filter((b) => b.startedAt && !b.doneAt).map((b) => b.title)).toEqual(["Practice matches"]);
    for (const table of ["invIssues", "invShifts", "invAnnouncements"] as const) expect(await ctx.db.query(table).first()).not.toBeNull();
  });
  expect(await owner.as.query(api.invDemo.state, {})).toEqual({ isDemo: true, canLoad: false });
});

// Los Angeles is 8 hours behind in January. Just after and just before midnight, early, midday and late.
test.each(["08:00:00", "08:00:30", "08:07:00", "14:30:00", "20:00:00", "03:30:00", "07:55:00", "07:59:59"])("at %s UTC it is the middle of the practice matches", async (time) => {
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse(`2027-01-15T${time}Z`) });
  const { t, owner } = await loaded();
  const now = Date.now();
  const day = (await owner.as.query(api.invSchedule.list, { now }))!;
  expect(day.isEventDay).toBe(true);
  expect(day.blocks.map((b) => `${b.title}: ${b.state}`)).toEqual([
    "Load-in: done", "Drivers' meeting: done", "Calibration and tuning: done", "Lunch: done", "Free practice and autos: done",
    "Practice matches: running", "Clean-up and load-out: next",
  ]);
  const queue = await owner.as.query(api.invQueue.state, {});
  expect([queue.onField?.label, queue.queuing?.label, queue.next.map((m) => m.label)]).toEqual(["5", "6", ["7"]]);
  expect((await t.query(internal.invBoard.board, { now })).phase).toBe("running");
  const ready = await owner.as.query(api.invReady.state, {});
  expect(ready.teams.filter((x) => x.readyAt !== null).map((x) => x.number)).toEqual([9989, 9982, 9983]);
  expect(ready.suggested).toEqual([9989, 9982, 9983]);
  expect(ready.teams.filter((x) => x.played === 0).map((x) => x.number)).toEqual([9989, 9990]);
  expect((await owner.as.query(api.invToday.get, { now }))!.items.find((i) => i.key === "not-played")).toMatchObject({ text: "2 teams haven't played yet", note: "Team 9989, 9990" });
});

describe("the plan", () => {
  test("every match has three places a side, at least one team, nobody twice, and most have an empty place", () => {
    for (const m of DEMO_MATCHES) {
      const teams = teamsIn(m);
      expect([m.red.length, m.blue.length, new Set(teams).size]).toEqual([3, 3, teams.length]);
      expect(teams.length).toBeGreaterThan(0);
    }
    expect(DEMO_MATCHES.filter((m) => teamsIn(m).length < 6).length).toBeGreaterThan(DEMO_MATCHES.length / 2);
  });
  test("the day fits inside midnight to midnight and covers the current time", () => {
    for (let now = 0; now < 1440; now++) {
      const blocks = demoBlocks(now);
      const last = blocks.at(-1)!;
      expect(blocks[0]!.plannedStartMin).toBeGreaterThanOrEqual(0);
      expect(last.plannedStartMin + last.lengthMin).toBeLessThanOrEqual(1440);
      expect(blocks[0]!.plannedStartMin <= now && now < last.plannedStartMin + last.lengthMin).toBe(true);
      for (const b of blocks) expect(b.lengthMin >= b.shortestMin && b.shortestMin >= 1).toBe(true);
      const matches = blocks[5]!;
      expect(matches.title).toBe("Practice matches");
      if (now >= 10 && now < 1430) expect(matches.plannedStartMin <= now && now < matches.plannedStartMin + matches.lengthMin).toBe(true);
    }
  });
});

test("clearing needs the demo and the typed words", async () => {
  const t = await setupWithEvent();
  const owner = await staff(t, "owner");
  await expect(owner.as.mutation(api.invDemo.clear, { confirm: CLEAR_WORDS })).rejects.toThrow(/isn't the demo/);
  await owner.as.mutation(api.invDemo.load, {});
  const before = await count(t);
  await expect(owner.as.mutation(api.invDemo.clear, { confirm: "yes" })).rejects.toThrow(/Type/);
  expect(await count(t)).toBe(before);
});

test("clearing removes the event, keeps staff, and the demo can load again", async () => {
  const { t, owner } = await loaded();
  const people = await t.run((ctx) => ctx.db.query("invUsers").collect());
  const loadedVersion = (await t.run((ctx) => ctx.db.query("invQueue").first()))!.version;
  await owner.as.mutation(api.invDemo.clear, { confirm: " Clear Demo " });
  expect(await count(t)).toBe(0);
  expect(await t.run((ctx) => ctx.db.query("invUsers").collect())).toEqual(people);
  const queue = await t.run((ctx) => ctx.db.query("invQueue").first());
  // Always rising, so an old screen can never match a new queue.
  expect(queue!.version).toBeGreaterThan(loadedVersion);
  expect(queue!.finished).toBe(false);
  expect(queue?.onField ?? queue?.queuing).toBeUndefined();
  expect(await owner.as.query(api.invDemo.state, {})).toEqual({ isDemo: false, canLoad: true });
  await owner.as.mutation(api.invDemo.load, {});
});

test("a large event clears in steps, and a leftover step can't touch real data", async () => {
  vi.useFakeTimers();
  const { t, owner } = await loaded();
  await t.run(async (ctx) => {
    for (let i = 0; i < 2300; i++) await ctx.db.insert("invCheckIns", { teamNumber: 9980, headcount: 1, status: "waiting", submittedAt: 0, submitKey: `${i}` });
  });
  await owner.as.mutation(api.invDemo.clear, { confirm: CLEAR_WORDS });
  expect(await count(t)).toBeGreaterThan(0);
  await t.finishAllScheduledFunctions(() => vi.runAllTimers());
  expect(await count(t)).toBe(0);
  await t.run((ctx) => ctx.db.insert("invBlocks", { title: "Real", plannedStartMin: 0, lengthMin: 1, shortestMin: 1 }));
  await t.mutation(internal.invDemo.clearMore, {});
  expect(await count(t)).toBe(1);
});
