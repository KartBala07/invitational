import { beforeEach, describe, expect, test } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import { setupWithEvent, staff, type T } from "./setup";

type Person = Awaited<ReturnType<typeof staff>>["as"];
let t: T;
let volunteer: Person;
let org: Person;
beforeEach(async () => {
  t = await setupWithEvent();
  volunteer = (await staff(t, "queuer")).as;
  org = (await staff(t, "organizer")).as;
});
/** Exactly what the version before check-out and pits at the door saved. */
const addTeam = (number: number, change: Partial<Doc<"invTeams">> = {}) => t.run((ctx) => ctx.db.insert("invTeams", {
  number, name: `Team ${number}`, status: "accepted", requestedAt: 1, feeReceived: false, formsReceived: false, checkIn: "none", ...change,
}));
const team = (number: number) => t.run(async (ctx) => (await ctx.db.query("invTeams").withIndex("by_number", (q) => q.eq("number", number)).unique())!);
const byPhone = async (number: number, headcount = 5) => {
  const { token } = await org.mutation(api.invCheckIn.newCode, {});
  await t.mutation(api.invCheckIn.submit, { token, teamNumber: number, submitKey: `submit-key-number-${number}`, headcount, contactName: "Casey Example", contactPhone: "555-0142", needs: "", website: "" });
  return (await volunteer.query(api.invCheckIn.waiting, {})).find((r) => r.teamNumber === number)!;
};
const desk = (teamNumber: number, more: { pit?: string; evenIfPitTaken?: boolean } = {}) => volunteer.mutation(api.invCheckIn.checkInAtDesk, { teamNumber, ...more });
const today = async (who: Person) => (await who.query(api.invToday.get, { now: Date.now() }))!.items.map((i) => `${i.key}: ${i.text}. ${i.note}`);

describe("a pit while checking in", () => {
  test("is saved in the same step, at the desk and from the phone, and can stay blank", async () => {
    for (const n of [9981, 9982, 9983]) await addTeam(n, n === 9983 ? { pit: "C1" } : {});
    expect(await desk(9981, { pit: "  A1 " })).toBeNull();
    const row = await byPhone(9982);
    expect(row.pit).toBeNull();
    expect(await volunteer.mutation(api.invCheckIn.confirm, { checkInId: row.id, pit: "A2" })).toBeNull();
    expect(await desk(9983, { pit: " " })).toBeNull();
    expect([await team(9981), await team(9982), await team(9983)]).toMatchObject([
      { checkIn: "confirmed", pit: "A1" }, { checkIn: "confirmed", pit: "A2", headcount: 5 }, { checkIn: "confirmed", pit: "C1" },
    ]);
  });
  test("warns when another team has it, saves nothing, and goes ahead after a clear yes", async () => {
    await addTeam(9981, { pit: "a1", checkIn: "confirmed" });
    await addTeam(9982);
    await addTeam(9983);
    const row = await byPhone(9983);
    const taken = { pitTaken: { pit: "A1", by: [9981] } };
    expect(await desk(9982, { pit: "A1" })).toEqual(taken);
    expect(await volunteer.mutation(api.invCheckIn.confirm, { checkInId: row.id, pit: "A1" })).toEqual(taken);
    expect([(await team(9982)).checkIn, (await team(9983)).checkIn, (await team(9982)).pit]).toEqual(["none", "phone", undefined]);
    expect(await desk(9982, { pit: "A1", evenIfPitTaken: true })).toBeNull();
    expect(await team(9982)).toMatchObject({ checkIn: "confirmed", pit: "A1" });
  });
  test("a team that isn't coming, or has left, doesn't hold a pit", async () => {
    await addTeam(9981, { pit: "A1", status: "withdrawn" });
    await addTeam(9982, { pit: "A2", checkIn: "confirmed" });
    await volunteer.mutation(api.invCheckIn.checkOut, { teamNumber: 9982 });
    for (const [n, pit] of [[9983, "A1"], [9984, "A2"]] as const) { await addTeam(n); expect(await desk(n, { pit })).toBeNull(); }
  });
  test("two people give the same pit at the same moment: one of them is warned", async () => {
    await addTeam(9981); await addTeam(9982);
    const results = await Promise.all([desk(9981, { pit: "A1" }), desk(9982, { pit: "A1" })]);
    expect(results.filter((r) => r === null)).toHaveLength(1);
  });
  test("a pit that's too long is refused and the team isn't checked in", async () => {
    await addTeam(9981);
    await expect(desk(9981, { pit: "x".repeat(21) })).rejects.toThrow(/INVALID/);
    expect((await team(9981)).checkIn).toBe("none");
  });
});

describe("most people per team", () => {
  test("isn't set at first, then warns organizers and never blocks", async () => {
    await addTeam(9981, { headcount: 9 });
    await addTeam(9982, { headcount: 6 });
    expect((await t.query(api.invEvent.publicInfo, {}))!.mostPeople).toBeNull();
    await desk(9981); await desk(9982);
    expect((await today(org)).join()).not.toMatch(/people/);
    await org.mutation(api.invEvent.updateSettings, { mostPeople: 6 });
    expect((await t.query(api.invEvent.publicInfo, {}))!.mostPeople).toBe(6);
    expect(await today(org)).toContain("too-many: 1 team has more than 6 people. Team 9981 has 9");
    expect((await today(volunteer)).join()).not.toMatch(/too-many/);
    await addTeam(9983);
    const row = await byPhone(9983, 30);
    expect(await volunteer.mutation(api.invCheckIn.confirm, { checkInId: row.id })).toBeNull();
    expect((await team(9983)).checkIn).toBe("confirmed");
    await org.mutation(api.invEvent.updateSettings, { mostPeople: null });
    expect((await org.query(api.invEvent.settings, {}))!.mostPeople).toBeNull();
    for (const mostPeople of [0, 1.5, 501, NaN]) await expect(org.mutation(api.invEvent.updateSettings, { mostPeople })).rejects.toThrow(/INVALID/);
  });
});

describe("checking out", () => {
  const matches = (...reds: number[][]) => t.run(async (ctx) => {
    for (const [i, red] of reds.entries()) await ctx.db.insert("invMatches", { order: i + 1, label: `${i + 1}`, red, blue: [], here: [], skipped: false });
  });
  const ready = async () => (await volunteer.query(api.invReady.state, {}));
  test("takes the team off the ready list, out of suggestions and out of what's missing; undo brings it back", async () => {
    for (const n of [9981, 9982]) { await addTeam(n); await desk(n); await volunteer.mutation(api.invReady.setReady, { teamNumber: n, ready: true }); }
    expect(await volunteer.mutation(api.invCheckIn.checkOut, { teamNumber: 9981 })).toEqual({ stillIn: [] });
    expect(await team(9981)).toMatchObject({ checkIn: "confirmed" });
    expect((await ready()).suggested).toEqual([9982]);
    expect((await ready()).teams.map((x) => x.number)).toEqual([9982]);
    await expect(volunteer.mutation(api.invReady.setReady, { teamNumber: 9981, ready: true })).rejects.toThrow(/checked out/);
    expect(await volunteer.mutation(api.invReady.makeMatch, { teams: [9981, null, null, null, null, null] })).toMatchObject({ status: "changed", gone: [9981] });
    expect((await org.query(api.invTeams.list, {})).teams.map((x) => [x.number, x.checkedOut])).toEqual([[9981, true], [9982, false]]);
    await volunteer.mutation(api.invCheckIn.undoCheckOut, { teamNumber: 9981 });
    expect((await ready()).teams.find((x) => x.number === 9981)).toMatchObject({ isHere: true, readyAt: null });
  });
  test("names the coming matches it's still in, not the ones it played", async () => {
    await addTeam(9981, { checkIn: "confirmed" }); await addTeam(9982, { checkIn: "confirmed" });
    await matches([9981], [9982], [9981], [9982, 9981]);
    await t.run((ctx) => ctx.db.insert("invQueue", { key: "queue", version: 1, onField: 2, queuing: 3, played: [1], finished: false, updatedAt: 1 }));
    expect(await volunteer.mutation(api.invCheckIn.checkOut, { teamNumber: 9981 })).toEqual({ stillIn: ["3", "4"] });
    // It isn't one of the teams that haven't played. 9982 is on the field, so it has.
    expect((await today(org)).join()).not.toMatch(/not-played/);
  });
  test("a team that never played but left isn't listed on Home", async () => {
    await addTeam(9981, { checkIn: "confirmed" }); await addTeam(9982, { checkIn: "confirmed" }); await addTeam(9983);
    await matches([9981]);
    await t.run((ctx) => ctx.db.insert("invQueue", { key: "queue", version: 1, onField: 1, finished: false, updatedAt: 1 }));
    expect((await today(org)).join()).toContain("2 teams haven't played yet. Team 9982, 9983");
    await volunteer.mutation(api.invCheckIn.checkOut, { teamNumber: 9982 });
    expect((await today(org)).join()).toContain("1 team hasn't played yet. Team 9983");
  });
  test("only a team that's here can leave; double taps are harmless; undoing the check-in clears it", async () => {
    await addTeam(9981);
    await expect(volunteer.mutation(api.invCheckIn.checkOut, { teamNumber: 9981 })).rejects.toThrow(/isn't checked in/);
    await expect(volunteer.mutation(api.invCheckIn.checkOut, { teamNumber: 9999 })).rejects.toThrow(/NOT_FOUND/);
    await desk(9981);
    for (let i = 0; i < 2; i++) await volunteer.mutation(api.invCheckIn.checkOut, { teamNumber: 9981 });
    await org.mutation(api.invCheckIn.undoCheckIn, { teamNumber: 9981 });
    expect((await team(9981)).checkedOutAt).toBeUndefined();
    const history = JSON.stringify(await t.run((ctx) => ctx.db.query("invHistory").collect()));
    expect(history.match(/Checked out/g)).toHaveLength(1);
  });
});
