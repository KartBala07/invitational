import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { DAY, MINUTE, dayBounds, zonedTime } from "../../convex/invLib/time";
import { setup, setupWithEvent, staff as signIn, type T } from "./setup";

/** setup.ts can give two people the same event code. Codes don't matter after sign-in, so make them differ. */
async function staff(t: T, ...who: [role: "owner" | "organizer" | "queuer", name?: string]) {
  const person = await signIn(t, ...who);
  await t.run((ctx) => ctx.db.patch("invUsers", person.id, { codeHash: `test-${person.id}` }));
  return person;
}

const DATE = "2027-06-05";
const TZ = "America/Los_Angeles";
const at = (h: number, m = 0) => zonedTime(DATE, h * 60 + m, TZ);
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(at(6)); });
afterEach(() => { vi.useRealTimers(); });

async function ready() {
  const t = await setupWithEvent();
  await t.run(async (ctx) => {
    const event = (await ctx.db.query("invEvent").unique())!;
    await ctx.db.patch("invEvent", event._id, { date: DATE, timeZone: TZ, ...dayBounds(DATE, TZ) });
  });
  return { t, organizer: await staff(t, "organizer", "Pat"), queuer: await staff(t, "queuer", "Sam") };
}
type As = Awaited<ReturnType<typeof ready>>["organizer"]["as"];
const look = async (as: As, now = Date.now()) => (await as.query(api.invToday.get, { now }))!;
const texts = async (as: As) => (await look(as)).items.map((i) => i.text);
const team = (t: T, number: number, checkIn: "none" | "phone" | "confirmed" = "none", status: "accepted" | "requested" = "accepted") =>
  t.run((ctx) => ctx.db.insert("invTeams", {
    number, name: `Team ${number}`, status, requestedAt: 0, feeReceived: false, formsReceived: false, checkIn, notes: "PRIVATE-NOTE",
  }));

test("needs a sign-in, and copes with no event", async () => {
  const { t } = await ready();
  await expect(t.query(api.invToday.get, { now: Date.now() })).rejects.toThrow("NOT_SIGNED_IN");
  const empty = setup();
  const { as } = await staff(empty, "queuer");
  expect(await as.query(api.invToday.get, { now: Date.now() })).toBeNull();
});

test("nothing to do: an empty list, with what's running and next", async () => {
  const { organizer: { as }, queuer } = await ready();
  const blockId = await as.mutation(api.invSchedule.add, { title: "Opening", plannedStartMin: 540, lengthMin: 30, shortestMin: 30 });
  await as.mutation(api.invSchedule.add, { title: "Matches", plannedStartMin: 570, lengthMin: 60, shortestMin: 60 });
  vi.setSystemTime(at(9));
  await as.mutation(api.invSchedule.start, { blockId });
  expect(await look(queuer.as)).toEqual({
    timeZone: TZ, date: DATE, isEventDay: true, sentence: "On time", items: [],
    running: { title: "Opening", start: at(9), end: at(9, 30) }, next: { title: "Matches", start: at(9, 30), end: at(10, 30) },
  });
});

test("everything at once, most pressing first, each with the page that fixes it", async () => {
  const { t, organizer, queuer } = await ready();
  const { as } = organizer;
  await as.mutation(api.invSchedule.add, { title: "Opening", plannedStartMin: 540, lengthMin: 30, shortestMin: 30, mustEndMin: 575 });
  await as.mutation(api.invVolunteers.add, { title: "Parking", place: "Lot", startMin: 600, endMin: 660, needed: 2 });
  await as.mutation(api.invVolunteers.add, { title: "Cleanup", startMin: 900, endMin: 960, needed: 2 });
  const taken = await queuer.as.mutation(api.invIssues.report, { title: "Wet floor", place: "Pits", urgent: true });
  await queuer.as.mutation(api.invIssues.take, { issueId: taken });
  await queuer.as.mutation(api.invIssues.report, { title: "Field lost power", urgent: true });
  await queuer.as.mutation(api.invIssues.report, { title: "Small thing", urgent: false });
  await team(t, 9981); await team(t, 9982, "phone"); await team(t, 9983, "confirmed"); await team(t, 9984, "none", "requested");
  await t.run(async (ctx) => {
    const contactId = await ctx.db.insert("invContacts", { source: "checkin", cryptoId: "x", phoneEnc: "SECRET-PHONE", createdAt: 0 });
    await ctx.db.insert("invCheckIns", { teamNumber: 9982, headcount: 3, needs: "PRIVATE-NEED", contactId, status: "waiting", submittedAt: 0, submitKey: "a" });
    await ctx.db.insert("invCheckIns", { teamNumber: 9999, headcount: 3, status: "needsLook", submittedAt: 0, submitKey: "b" });
    const tv = { approvedBy: organizer.id, approvedAt: 0, expiresAt: at(23) };
    await ctx.db.insert("invTvs", { ...tv, name: "Gym", lastSeenAt: at(9, 7) });
    await ctx.db.insert("invTvs", { ...tv, name: "Hall", lastSeenAt: at(9, 9) });
    await ctx.db.insert("invTvs", { ...tv, name: "Old", lastSeenAt: 0, revokedAt: 1 });
  });
  vi.setSystemTime(at(9, 10));
  const today = await look(as);
  expect(today.items.map((i) => [i.text, i.note, i.page, i.attention])).toEqual([
    ["Urgent: Field lost power", "Nobody is on it yet", "issues", true],
    ["Urgent: Wet floor", "Pits. Sam is on it", "issues", false],
    ["Opening will miss its must-end time", "By 5 minutes at this pace", "schedule", true],
    ["The day is 10 minutes behind", null, "schedule", true],
    ["1 check-in to confirm", "Team 9982", "teams", true],
    ["1 check-in needs a look", "Team number entered: 9999", "teams", true],
    ["Parking needs 2 more people", "Starts in 50 min. Lot", "volunteers", true],
    ["1 team hasn't checked in", "Team 9981", "teams", true],
    ["The TV \"Gym\" stopped updating", "Check that it's on and connected to the internet", "tvs", true],
  ]);
  // A queuer gets the same list without TVs, and nobody gets contact details or notes.
  const seen = await look(queuer.as);
  expect(seen.items.map((i) => i.text)).toEqual(today.items.slice(0, -1).map((i) => i.text));
  expect(JSON.stringify([today, seen])).not.toMatch(/PRIVATE|SECRET/);
});

test("teams not here show from two hours before the first block until the day is done", async () => {
  const { t, organizer: { as } } = await ready();
  const blockId = await as.mutation(api.invSchedule.add, { title: "Opening", plannedStartMin: 540, lengthMin: 30, shortestMin: 30 });
  for (let n = 9981; n <= 9988; n++) await team(t, n);
  vi.setSystemTime(at(7) - 1);
  expect(await texts(as)).toEqual([]);
  vi.setSystemTime(at(7));
  expect((await look(as)).items).toMatchObject([{ text: "8 teams haven't checked in", note: "Team 9981, 9982, 9983, 9984, 9985, 9986 and 2 more" }]);
  vi.setSystemTime(at(9));
  await as.mutation(api.invSchedule.start, { blockId });
  expect(await texts(as)).toEqual(["8 teams haven't checked in"]);
  await as.mutation(api.invSchedule.done, { blockId });
  expect(await texts(as)).toEqual([]);
});

test("a shift gap shows from two hours before until the shift ends", async () => {
  const { organizer: { as } } = await ready();
  await as.mutation(api.invVolunteers.add, { title: "Gate", startMin: 600, endMin: 660, needed: 1 });
  const notes = async (h: number, m = 0) => { vi.setSystemTime(at(h, m)); return (await look(as)).items.map((i) => i.note); };
  expect(await notes(7, 59)).toEqual([]);
  expect(await notes(8)).toEqual(["Starts in 120 min"]);
  expect(await notes(10)).toEqual(["Running now"]);
  expect(await notes(11)).toEqual([]);
});

test("nothing about the day shows on another day", async () => {
  vi.setSystemTime(at(9, 30) - 3 * DAY); // test time can't go backwards, so start early
  const { t, organizer: { as } } = await ready();
  await as.mutation(api.invSchedule.add, { title: "Opening", plannedStartMin: 540, lengthMin: 30, shortestMin: 30 });
  await as.mutation(api.invVolunteers.add, { title: "Gate", startMin: 540, endMin: 600, needed: 1 });
  await team(t, 9981);
  for (const now of [at(9, 30) - 3 * DAY, at(9, 30) + 3 * DAY]) {
    vi.setSystemTime(now);
    expect(await look(as)).toMatchObject({ isEventDay: false, items: [], sentence: "On time" });
  }
});

test("a page clock more than a day out is ignored", async () => {
  const { organizer: { as } } = await ready();
  await as.mutation(api.invSchedule.add, { title: "Opening", plannedStartMin: 540, lengthMin: 30, shortestMin: 30 });
  vi.setSystemTime(at(9, 10));
  for (const now of [0, NaN, at(9) + 2 * DAY]) expect((await look(as, now)).sentence).toBe("10 minutes behind");
  expect((await look(as, at(9, 10) - 3 * MINUTE)).sentence).toBe("7 minutes behind");
});
