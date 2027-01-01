import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { MINUTE, dayBounds, zonedTime } from "../../convex/invLib/time";
import { setupWithEvent, staff as signIn, type T } from "./setup";

/** setup.ts can give two people the same event code. Codes don't matter after sign-in, so make them differ. */
async function staff(t: T, ...who: [role: "owner" | "organizer" | "queuer", name?: string]) {
  const person = await signIn(t, ...who);
  await t.run((ctx) => ctx.db.patch("invUsers", person.id, { codeHash: `test-${person.id}` }));
  return person;
}

const DATE = "2027-06-05";
const TZ = "America/Los_Angeles";
const at = (h: number, m = 0) => zonedTime(DATE, h * 60 + m, TZ);
const wall = (ms: number) => new Date(ms - at(0)).toISOString().slice(11, 16);

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(at(8)); });
afterEach(() => { vi.useRealTimers(); });

async function ready() {
  const t = await setupWithEvent();
  await t.run(async (ctx) => {
    const event = (await ctx.db.query("invEvent").unique())!;
    await ctx.db.patch("invEvent", event._id, { date: DATE, timeZone: TZ, ...dayBounds(DATE, TZ) });
  });
  const organizer = await staff(t, "organizer");
  return { t, organizer, as: organizer.as };
}
type As = Awaited<ReturnType<typeof ready>>["as"];
const fields = (title: string, h: number, m: number, lengthMin: number, shortestMin = lengthMin, mustEndMin?: number) =>
  ({ title, plannedStartMin: h * 60 + m, lengthMin, shortestMin, mustEndMin });
async function fullDay(as: As) {
  const ids: Record<string, Id<"invBlocks">> = {};
  for (const f of [
    fields("Opening", 9, 0, 30), fields("Matches", 9, 30, 150, 120), fields("Lunch", 12, 0, 60, 30),
    fields("Finals", 13, 0, 180, 170), fields("Awards", 16, 15, 30, 30, 17 * 60),
  ]) ids[f.title] = await as.mutation(api.invSchedule.add, f);
  return ids as Record<"Opening" | "Matches" | "Lunch" | "Finals" | "Awards", Id<"invBlocks">>;
}
const look = async (as: As) => (await as.query(api.invSchedule.list, { now: Date.now() }))!;
const row = async (t: T, id: Id<"invBlocks">) => (await t.run((ctx) => ctx.db.get("invBlocks", id)))!;

test("who may do what", async () => {
  const { t, as } = await ready();
  const { Opening: blockId } = await fullDay(as);
  const queuer = (await staff(t, "queuer")).as;
  const f = fields("X", 10, 0, 10);
  const changes = (who: As | T) => [
    () => who.mutation(api.invSchedule.add, f),
    () => who.mutation(api.invSchedule.edit, { blockId, fields: f }),
    () => who.mutation(api.invSchedule.remove, { blockId }),
    () => who.mutation(api.invSchedule.start, { blockId }),
    () => who.mutation(api.invSchedule.done, { blockId }),
    () => who.mutation(api.invSchedule.undoStart, { blockId }),
    () => who.mutation(api.invSchedule.undoDone, { blockId }),
    () => who.mutation(api.invSchedule.applySuggestion, { blockId, fromMin: 30, toMin: 20 }),
  ];
  for (const call of changes(t)) await expect(call()).rejects.toThrow("NOT_SIGNED_IN");
  for (const call of changes(queuer)) await expect(call()).rejects.toThrow("NOT_ALLOWED");
  await expect(t.query(api.invSchedule.list, { now: Date.now() })).rejects.toThrow("NOT_SIGNED_IN");
  vi.setSystemTime(at(9, 40));
  const seen = await look(queuer);
  expect(seen).toMatchObject({ canEdit: false, suggestions: [], sentence: "40 minutes behind" });
  expect(seen.blocks).toHaveLength(5);
  expect((await look(as)).canEdit).toBe(true);
});

test("a 40-minute delay, start to finish", async () => {
  const { t, as } = await ready();
  const id = await fullDay(as);
  expect(await look(as)).toMatchObject({ sentence: "On time", isEventDay: true, suggestions: [] });

  vi.setSystemTime(at(9, 40));
  await as.mutation(api.invSchedule.start, { blockId: id.Opening });
  let day = await look(as);
  expect(day.sentence).toBe("40 minutes behind");
  expect(day.blocks.map((b) => `${b.title} ${b.state} ${wall(b.expectedStart)}`)).toEqual([
    "Opening running 09:40", "Matches next 10:10", "Lunch later 12:40", "Finals later 13:40", "Awards later 16:40",
  ]);
  expect(day.blocks[4]!.missesMustEndBy).toBe(10);

  // Shorten lunch: awards make it again.
  const lunch = day.suggestions.find((s) => s.title === "Lunch")!;
  expect(lunch).toMatchObject({ fromMin: 60, toMin: 30, savesMin: 30 });
  const use = { blockId: lunch.blockId, fromMin: lunch.fromMin, toMin: lunch.toMin };
  await Promise.all([as.mutation(api.invSchedule.applySuggestion, use), as.mutation(api.invSchedule.applySuggestion, use)]);
  expect((await row(t, id.Lunch)).lengthMin).toBe(30);
  day = await look(as);
  expect(day.blocks[4]!.missesMustEndBy).toBe(0);
  expect(wall(day.blocks[3]!.expectedStart)).toBe("13:10");

  vi.setSystemTime(at(10, 10));
  await as.mutation(api.invSchedule.start, { blockId: id.Matches, finishing: id.Opening });
  vi.setSystemTime(at(12, 40));
  await as.mutation(api.invSchedule.done, { blockId: id.Matches });
  await as.mutation(api.invSchedule.start, { blockId: id.Lunch });
  vi.setSystemTime(at(13, 10));
  await as.mutation(api.invSchedule.start, { blockId: id.Finals, finishing: id.Lunch });
  expect((await look(as)).sentence).toBe("10 minutes behind");
  vi.setSystemTime(at(16, 10));
  await as.mutation(api.invSchedule.done, { blockId: id.Finals });
  expect((await look(as)).sentence).toBe("On time"); // the gap before Awards absorbed it
  vi.setSystemTime(at(16, 15));
  await as.mutation(api.invSchedule.start, { blockId: id.Awards });
  vi.setSystemTime(at(16, 45));
  await as.mutation(api.invSchedule.done, { blockId: id.Awards });
  day = await look(as);
  expect(day.sentence).toBe("On time");
  expect(day.blocks.every((b) => b.state === "done")).toBe(true);
});

describe("Start and Done", () => {
  test("double taps and two people at once change nothing extra", async () => {
    const { t, as } = await ready();
    const other = (await staff(t, "owner")).as;
    const id = await fullDay(as);
    vi.setSystemTime(at(9));
    await Promise.all([as, other, as].map((who) => who.mutation(api.invSchedule.start, { blockId: id.Opening })));
    vi.setSystemTime(at(9, 5));
    await as.mutation(api.invSchedule.start, { blockId: id.Opening });
    expect((await row(t, id.Opening)).startedAt).toBe(at(9));
    vi.setSystemTime(at(9, 30));
    await as.mutation(api.invSchedule.done, { blockId: id.Opening });
    vi.setSystemTime(at(9, 31));
    await other.mutation(api.invSchedule.done, { blockId: id.Opening });
    expect((await row(t, id.Opening)).doneAt).toBe(at(9, 30));
    const log = await t.run((ctx) => ctx.db.query("invHistory").collect());
    expect(log.filter((h) => h.action === "Started a schedule block")).toHaveLength(1);
    expect(log.filter((h) => h.action === "Finished a schedule block")).toHaveLength(1);
  });
  test("starting over a running block needs that block named, and finishes it", async () => {
    const { t, as } = await ready();
    const id = await fullDay(as);
    vi.setSystemTime(at(9));
    await as.mutation(api.invSchedule.start, { blockId: id.Opening });
    await expect(as.mutation(api.invSchedule.start, { blockId: id.Matches })).rejects.toThrow("Opening is running");
    expect((await row(t, id.Opening)).doneAt).toBeUndefined();
    vi.setSystemTime(at(9, 30));
    // Two organizers pick different blocks at the same moment: one wins, the other is told.
    const results = await Promise.allSettled([id.Matches, id.Lunch].map((blockId) => as.mutation(api.invSchedule.start, { blockId, finishing: id.Opening })));
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect((await look(as)).blocks.filter((b) => b.state === "running")).toHaveLength(1);
    expect((await row(t, id.Opening)).doneAt).toBe(at(9, 30));
  });
  test("undoing a start also takes back the finish it caused", async () => {
    const { t, as } = await ready();
    const id = await fullDay(as);
    vi.setSystemTime(at(9));
    await as.mutation(api.invSchedule.start, { blockId: id.Opening });
    vi.setSystemTime(at(9, 10));
    await as.mutation(api.invSchedule.start, { blockId: id.Matches, finishing: id.Opening });
    for (let i = 0; i < 2; i++) await as.mutation(api.invSchedule.undoStart, { blockId: id.Matches });
    expect((await look(as)).blocks.map((b) => b.state)).toEqual(["running", "next", "later", "later", "later"]);
    expect((await row(t, id.Opening)).startedAt).toBe(at(9));
  });
  test("undoing Done keeps the start, and is refused while something else runs", async () => {
    const { t, as } = await ready();
    const id = await fullDay(as);
    vi.setSystemTime(at(9));
    await as.mutation(api.invSchedule.start, { blockId: id.Opening });
    vi.setSystemTime(at(9, 10));
    await as.mutation(api.invSchedule.done, { blockId: id.Opening });
    for (let i = 0; i < 2; i++) await as.mutation(api.invSchedule.undoDone, { blockId: id.Opening });
    expect(await row(t, id.Opening)).toMatchObject({ startedAt: at(9) });
    expect((await row(t, id.Opening)).doneAt).toBeUndefined();
    await as.mutation(api.invSchedule.done, { blockId: id.Opening });
    await as.mutation(api.invSchedule.start, { blockId: id.Matches });
    await expect(as.mutation(api.invSchedule.undoDone, { blockId: id.Opening })).rejects.toThrow("Matches is running");
    await expect(as.mutation(api.invSchedule.start, { blockId: id.Opening })).rejects.toThrow("already done");
    await expect(as.mutation(api.invSchedule.done, { blockId: id.Lunch })).rejects.toThrow("hasn't started");
  });
  test("can't start on another day", async () => {
    vi.setSystemTime(at(9) - 3 * 24 * 60 * MINUTE); // test time can't go backwards, so start early
    const { as } = await ready();
    const id = await fullDay(as);
    await expect(as.mutation(api.invSchedule.start, { blockId: id.Opening })).rejects.toThrow("day of the event");
    expect(await look(as)).toMatchObject({ isEventDay: false, sentence: "On time" });
  });
});

describe("editing", () => {
  test("a new start time moves the block; deleting twice is harmless", async () => {
    const { as } = await ready();
    const id = await fullDay(as);
    await as.mutation(api.invSchedule.edit, { blockId: id.Opening, fields: fields("  Late\nopening ", 18, 0, 30) });
    expect((await look(as)).blocks.map((b) => b.title)).toEqual(["Matches", "Lunch", "Finals", "Awards", "Late opening"]);
    for (let i = 0; i < 2; i++) await as.mutation(api.invSchedule.remove, { blockId: id.Lunch });
    expect((await look(as)).blocks).toHaveLength(4);
    await expect(as.mutation(api.invSchedule.edit, { blockId: id.Lunch, fields: fields("X", 9, 0, 5) })).rejects.toThrow("NOT_FOUND");
  });
  test("two people can change different parts of one block", async () => {
    const { t, as } = await ready();
    const id = await fullDay(as);
    const before = await row(t, id.Lunch);
    await as.mutation(api.invSchedule.edit, { blockId: id.Lunch, fields: { lengthMin: before.lengthMin + 5 } });
    await as.mutation(api.invSchedule.edit, { blockId: id.Lunch, fields: { title: "Long lunch" } });
    expect(await row(t, id.Lunch)).toEqual({ ...before, title: "Long lunch", lengthMin: before.lengthMin + 5 });
  });
  test("clearing the must-end time removes it", async () => {
    const { t, as } = await ready();
    const id = await fullDay(as);
    await as.mutation(api.invSchedule.edit, { blockId: id.Awards, fields: { mustEndMin: null } });
    expect((await row(t, id.Awards)).mustEndMin).toBeUndefined();
  });
  test.each([
    ["no name", fields(" ", 9, 0, 30)],
    ["shortest over length", fields("X", 9, 0, 30, 31)],
    ["zero length", fields("X", 9, 0, 0)],
    ["not whole", fields("X", 9, 0, 1.5)],
    ["not a number", fields("X", 9, 0, NaN)],
    ["past midnight", fields("X", 23, 50, 30)],
    ["must end before its end", fields("X", 9, 0, 30, 30, 9 * 60 + 20)],
  ])("refuses a block with %s", async (_name, f) => {
    const { as } = await ready();
    await expect(as.mutation(api.invSchedule.add, f)).rejects.toThrow("INVALID");
  });
});

describe("suggestions are checked again on the server", () => {
  test("refused when on time, when the length moved on, or for a made-up longer length", async () => {
    const { t, as } = await ready();
    const id = await fullDay(as);
    const use = (fromMin: number, toMin: number) => as.mutation(api.invSchedule.applySuggestion, { blockId: id.Lunch, fromMin, toMin });
    vi.setSystemTime(at(9));
    await expect(use(60, 30)).rejects.toThrow("CONFLICT");
    vi.setSystemTime(at(9, 20));
    await expect(use(55, 30)).rejects.toThrow("CONFLICT");
    await expect(use(60, 90)).rejects.toThrow("CONFLICT");
    await expect(use(60, 44.5)).rejects.toThrow("CONFLICT");
    expect((await row(t, id.Lunch)).lengthMin).toBe(60);
  });
  test("never cuts below the shortest, or by more than the delay", async () => {
    const { t, as } = await ready();
    const id = await fullDay(as);
    vi.setSystemTime(at(9, 20));
    await as.mutation(api.invSchedule.applySuggestion, { blockId: id.Lunch, fromMin: 60, toMin: 1 });
    expect((await row(t, id.Lunch)).lengthMin).toBe(40);
  });
});
