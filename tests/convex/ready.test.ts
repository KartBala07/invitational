import { beforeEach, describe, expect, test, vi, afterEach } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { setupWithEvent, staff, type T } from "./setup";

type Person = Awaited<ReturnType<typeof staff>>["as"];
let t: T;
let as: Person; // a volunteer
let now = 0;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime((now = Date.UTC(2027, 1, 6, 22)));
  t = await setupWithEvent();
  as = (await staff(t, "queuer")).as;
  await t.run(async (ctx) => {
    for (let i = 0; i < 12; i++) {
      await ctx.db.insert("invTeams", {
        number: 9980 + i, name: `Team ${i}`, status: i === 11 ? "requested" : "accepted", requestedAt: 0, feeReceived: false, formsReceived: false,
        checkIn: i === 10 ? "phone" : "confirmed", notes: "secret note", needs: "secret need",
      });
    }
  });
});
afterEach(() => { vi.useRealTimers(); });

const ready = () => as.query(api.invReady.state, {});
const team = async (n: number) => (await ready()).teams.find((x) => x.number === n)!;
const mark = async (...numbers: number[]) => {
  for (const teamNumber of numbers) { vi.setSystemTime((now += 60_000)); await as.mutation(api.invReady.setReady, { teamNumber, ready: true }); }
};
const make = (teams: (number | null)[], who = as) => who.mutation(api.invReady.makeMatch, { teams: Array.from({ length: 6 }, (_, i) => teams[i] ?? null) });
const queue = () => as.query(api.invQueue.state, {});
const step = async (name: "callNext" | "skip" | "undo") => as.mutation(api.invQueue[name], { version: (await queue()).version });
const played = async () => Object.fromEntries((await ready()).teams.filter((x) => x.played > 0).map((x) => [x.number, x.played]));

test("a volunteer runs the afternoon from nothing: ready, match, call, counts, TV, Undo, and the next suggestion", async () => {
  await mark(9981, 9982, 9983);
  expect((await ready()).suggested).toEqual([9981, 9982, 9983]);
  expect(await make([9981, null, 9982])).toEqual({ status: "saved", label: "1" });
  expect((await ready()).suggested).toEqual([9983]);
  expect((await team(9981))).toMatchObject({ readyAt: null, busy: { where: "coming", label: "1" }, played: 0 });
  await step("callNext");
  expect((await queue()).queuing).toMatchObject({ label: "1", red: [{ n: 9981 }, null, { n: 9982 }] });
  expect(await played()).toEqual({});
  await step("callNext");
  expect(await played()).toEqual({ 9981: 1, 9982: 1 });
  expect((await t.query(internal.invBoard.board, { now })).onField).toMatchObject({ label: "1", red: [{ n: 9981 }, { n: 9982, place: 3 }], blue: [] });
  await step("undo");
  expect(await played()).toEqual({});
  await step("callNext");
  await step("callNext"); // off the field: it still counts
  expect(await played()).toEqual({ 9981: 1, 9982: 1 });
  expect((await queue()).finished).toBe(true);
  // 9981 is ready first, but 9983 and 9984 haven't played.
  await mark(9981, 9984);
  expect((await ready()).suggested).toEqual([9983, 9984, 9981]);
  expect(await make([9983, 9984])).toEqual({ status: "saved", label: "2" });
  expect(await queue()).toMatchObject({ finished: false, next: [{ label: "2" }] });
  expect((await step("callNext")).moved).toBe(true);
  expect((await queue()).queuing!.label).toBe("2");
});

test("skipped matches don't count, and their teams are free again", async () => {
  await mark(9981);
  await make([9981]);
  await step("callNext");
  await step("skip");
  expect(await team(9981)).toMatchObject({ played: 0, busy: null, readyAt: null });
});

test("a team swapped in while queuing gets the match, not the one that broke down", async () => {
  await mark(9981, 9982, 9983);
  await make([9981, 9982]);
  await step("callNext");
  await as.mutation(api.invQueue.changePlace, { version: (await queue()).version, matchOrder: 1, place: 0, team: 9983 });
  expect(await team(9983)).toMatchObject({ readyAt: null, busy: { where: "queuing" } });
  await step("callNext");
  expect(await played()).toEqual({ 9982: 1, 9983: 1 });
});

describe("two people at once", () => {
  test("the same teams can't go into two matches, and the second person hears why", async () => {
    await mark(9981, 9982, 9983);
    const other = (await staff(t, "organizer")).as;
    const results = await Promise.all([make([9981, 9982]), make([9981, 9983], other)]);
    expect(results.map((r) => r.status).sort()).toEqual(["changed", "saved"]);
    expect(results.find((r) => r.status === "changed")).toMatchObject({ gone: [9981], message: "Nothing was saved. Team 9981 is already in Match 1." });
    expect((await t.run((ctx) => ctx.db.query("invMatches").collect()))).toHaveLength(1);
  });
  test("a team taken off the list meanwhile is named too", async () => {
    await mark(9981, 9982);
    await as.mutation(api.invReady.setReady, { teamNumber: 9982, ready: false });
    expect(await make([9981, 9982])).toMatchObject({ status: "changed", gone: [9982], message: expect.stringContaining("isn't on the ready list") as string });
    expect((await team(9981)).readyAt).not.toBeNull();
  });
  test("making a match doesn't spoil a Call from a screen opened before it", async () => {
    await mark(9981, 9982);
    await make([9981]);
    const { version } = await queue();
    await make([9982]);
    expect((await as.mutation(api.invQueue.callNext, { version })).moved).toBe(true);
  });
});

test("only accepted teams that are here can be ready, and a double tap keeps the place in line", async () => {
  await expect(mark(9990)).rejects.toThrow(/Check in Team 9990 first/);
  await expect(mark(9991)).rejects.toThrow(/isn't accepted/);
  await expect(mark(9999)).rejects.toThrow(/isn't on the list/);
  await mark(9981);
  const { readyAt } = await team(9981);
  await mark(9981);
  expect((await team(9981)).readyAt).toBe(readyAt);
  // Leaving the event, or an undone check-in, takes it off for good.
  const boss = (await staff(t, "organizer")).as;
  await boss.mutation(api.invCheckIn.undoCheckIn, { teamNumber: 9981 });
  await as.mutation(api.invCheckIn.checkInAtDesk, { teamNumber: 9981 });
  expect((await team(9981)).readyAt).toBeNull();
  await mark(9982);
  const teamId = await t.run(async (ctx) => (await ctx.db.query("invTeams").withIndex("by_number", (q) => q.eq("number", 9982)).unique())!._id);
  for (const status of ["withdrawn", "accepted"] as const) await boss.mutation(api.invTeams.setStatus, { teamId, status, evenIfInMatches: true });
  expect((await team(9982)).readyAt).toBeNull();
});

test("a match needs a team, and not the same one twice", async () => {
  await mark(9981);
  await expect(make([])).rejects.toThrow(/no teams/);
  await expect(make([9981, 9981])).rejects.toThrow(/twice/);
  await expect(as.mutation(api.invReady.makeMatch, { teams: [9981] })).rejects.toThrow(/six places/);
});

test("a pasted list still works beside the ready list", async () => {
  const boss = (await staff(t, "organizer")).as;
  await boss.mutation(api.invMatches.save, { text: "5,9981,9982,9983,9984,9985,9986", startOver: false });
  await mark(9981, 9987);
  expect((await ready()).suggested).toEqual([9987]);
  expect(await make([9987])).toEqual({ status: "saved", label: "6" });
  expect((await boss.query(api.invTeams.list, {})).teams.find((x) => x.number === 9981)).toMatchObject({ played: 0 });
  await step("callNext"); await step("callNext");
  expect((await boss.query(api.invTeams.list, {})).teams.find((x) => x.number === 9981)).toMatchObject({ played: 1 });
  expect((await as.query(api.invTeams.staffList, {})).find((x) => x.number === 9987)).toMatchObject({ played: 0 });
});

test("volunteers get numbers, names and turns only; signed-out people get nothing", async () => {
  await mark(9981);
  const answer = await ready();
  expect(Object.keys(answer).sort()).toEqual(["nextLabel", "suggested", "teams"]);
  for (const x of answer.teams) expect(Object.keys(x).sort()).toEqual(["busy", "isHere", "name", "number", "played", "readyAt"]);
  expect(JSON.stringify(answer)).not.toMatch(/secret/);
  await expect(t.query(api.invReady.state, {})).rejects.toThrow(/NOT_SIGNED_IN/);
  await expect(t.mutation(api.invReady.setReady, { teamNumber: 9981, ready: false })).rejects.toThrow(/NOT_SIGNED_IN/);
  await expect(make([9981], t)).rejects.toThrow(/NOT_SIGNED_IN/);
  // The match list itself stays with organizers.
  await expect(as.mutation(api.invMatches.add, { label: "9", red: [9981], blue: [] })).rejects.toThrow(/NOT_ALLOWED/);
});

test("Home says which teams haven't played, once the first match has been called", async () => {
  const item = async () => (await as.query(api.invToday.get, { now }))!.items.find((i) => i.key === "not-played");
  await mark(9981, 9982);
  await make([9980 + 1, 9982]);
  expect(await item()).toBeUndefined();
  await step("callNext"); await step("callNext");
  expect(await item()).toMatchObject({ text: "9 teams haven't played yet", page: "queue", note: "Team 9980, 9983, 9984, 9985, 9986, 9987, 9988, 9989, 9990" });
  await step("undo"); await step("undo");
  expect(await item()).toBeUndefined();
});

test("a queue saved by an older version, with no played list, still counts right", async () => {
  await mark(9981, 9982);
  await make([9981]); await make([9982]);
  await step("callNext"); await step("callNext"); await step("callNext"); // 1 has left the field, 2 is on it
  await t.run(async (ctx) => { await ctx.db.patch("invQueue", (await ctx.db.query("invQueue").first())!._id, { played: undefined }); });
  expect(await played()).toEqual({ 9981: 1, 9982: 1 });
  expect((await team(9981)).busy).toBeNull();
});
