import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { DAY, HOUR } from "../../convex/invLib/time";
import { setupWithEvent, staff, type T } from "./setup";

const NOON = Date.parse("2027-01-15T20:00:00Z"); // noon in Los Angeles
let t: T;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: NOON });
  t = await setupWithEvent();
});
afterEach(() => { vi.useRealTimers(); });
const day = async (now = Date.now()) => (await t.query(api.invVisitors.day, { now }))!;

test("a signed-out visitor gets exactly these fields, and nothing about people, check-ins, issues or needs", async () => {
  const owner = await staff(t, "owner", "Staff Person");
  await owner.as.mutation(api.invDemo.load, {});
  await t.run(async (ctx) => {
    await ctx.db.insert("invIssues", { title: "SECRET-ISSUE", urgent: true, status: "open", reportedBy: owner.id, createdAt: NOON, updatedAt: NOON });
    await ctx.db.insert("invShifts", { title: "SECRET-SHIFT", startMin: 0, endMin: 1400, needed: 3, people: [owner.id] });
    for (const team of await ctx.db.query("invTeams").collect()) await ctx.db.patch("invTeams", team._id, { name: "SECRET-NAME", needs: "SECRET-NEED", notes: "SECRET-NOTE", pit: "SECRET-PIT" });
  });
  const answer = await day();
  expect(Object.keys(answer).sort()).toEqual(["beforeYouCome", "isEventDay", "onField", "queuing", "schedule", "sentence"]);
  for (const b of answer.schedule) expect(Object.keys(b).sort()).toEqual(["end", "start", "state", "title"]);
  for (const m of [answer.onField, answer.queuing]) expect(Object.keys(m!).sort()).toEqual(["blue", "label", "red"]);
  expect(answer.onField).toEqual({ label: "Match 5", red: [9984, 9985, null], blue: [9986, null, null] });
  expect(answer.queuing).toEqual({ label: "Match 6", red: [9987, 9988, 9980], blue: [null, null, null] });
  expect(answer.schedule.find((b) => b.state === "running")!.title).toBe("Practice matches");
  expect(answer.sentence).toMatch(/behind$/);
  expect(answer.beforeYouCome).toContain("safety glasses");
  expect(JSON.stringify(answer)).not.toMatch(/SECRET|Staff Person|555-|@|ready|checkIn|headcount/i);
  // And the other public answer about the event.
  expect(Object.keys((await t.query(api.invEvent.publicInfo, {}))!).sort()).toEqual(["date", "mostPeople", "name", "registrationOpen", "timeZone", "venue"]);
});

test("before the day: the plan and the rules, no matches and no lateness, whatever clock the page claims", async () => {
  const { as } = await staff(t, "organizer");
  const date = (n: number) => new Date(NOON + n * DAY).toISOString().slice(0, 10);
  await as.mutation(api.invEvent.updateSettings, { date: date(1), beforeYouCome: " Bring <b>glasses</b>\nand a battery " });
  await as.mutation(api.invSchedule.add, { title: "Load-in", plannedStartMin: 480, lengthMin: 60, shortestMin: 30 });
  await t.run(async (ctx) => {
    await ctx.db.insert("invMatches", { order: 1, label: "1", red: [9981], blue: [], here: [], skipped: false });
    await ctx.db.insert("invQueue", { key: "queue", version: 1, onField: 1, queuing: 1, finished: false, updatedAt: 1 });
  });
  for (const claimed of [NOON, NOON + 20 * HOUR, NOON + 365 * DAY, NaN]) {
    expect(await day(claimed)).toMatchObject({ isEventDay: false, sentence: null, onField: null, queuing: null, beforeYouCome: "Bring <b>glasses</b>\nand a battery", schedule: [{ title: "Load-in", state: "next" }] });
  }
  vi.setSystemTime(NOON + DAY);
  // Old rows with two places still come out as three.
  expect(await day()).toMatchObject({ isEventDay: true, onField: { red: [9981, null, null], blue: [null, null, null] } });
  vi.setSystemTime(NOON + 2 * DAY);
  expect(await day()).toEqual({ beforeYouCome: null, isEventDay: false, sentence: null, schedule: [], onField: null, queuing: null });
  const later = (await staff(t, "organizer")).as; // the first sign-in has ended by now
  await later.mutation(api.invEvent.updateSettings, { beforeYouCome: " " });
  expect((await later.query(api.invEvent.settings, {}))!.beforeYouCome).toBe("");
  await expect(later.mutation(api.invEvent.updateSettings, { beforeYouCome: "x".repeat(2001) })).rejects.toThrow(/at most 2000/);
});

test("how late it is, and a passed-over block isn't shown", async () => {
  const { as } = await staff(t, "organizer");
  await as.mutation(api.invEvent.updateSettings, { date: "2027-01-15" });
  const add = (title: string, plannedStartMin: number) => as.mutation(api.invSchedule.add, { title, plannedStartMin, lengthMin: 60, shortestMin: 30 });
  await add("Load-in", 600);
  const lunch = await add("Lunch", 690);
  await as.mutation(api.invSchedule.start, { blockId: lunch });
  expect(await day()).toMatchObject({ sentence: "30 minutes behind", schedule: [{ title: "Lunch", state: "running" }] });
});

test("clearing the demo takes its made-up rules away, but not words someone wrote", async () => {
  const { as } = await staff(t, "owner");
  const rules = async () => (await as.query(api.invEvent.settings, {}))!.beforeYouCome;
  await as.mutation(api.invDemo.load, {});
  await as.mutation(api.invDemo.clear, { confirm: "clear demo" });
  expect(await rules()).toBe("");
  await as.mutation(api.invEvent.updateSettings, { beforeYouCome: "Our own rules" });
  await as.mutation(api.invDemo.load, {});
  await as.mutation(api.invDemo.clear, { confirm: "clear demo" });
  expect(await rules()).toBe("Our own rules");
});
