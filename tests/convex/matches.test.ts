import { beforeEach, describe, expect, test } from "vitest";
import { api } from "../../convex/_generated/api";
import { setupWithEvent, staff, type T } from "./setup";

type Person = Awaited<ReturnType<typeof staff>>["as"];
let t: T;
let as: Person;
const line = (label: string | number, first = 9981) => `${label},${Array.from({ length: 6 }, (_, i) => first + i).join(",")}`;
const text = (count: number) => Array.from({ length: count }, (_, i) => line(i + 1)).join("\n");
const save = (body: string, startOver = false) => as.mutation(api.invMatches.save, { text: body, startOver });
const list = async () => (await as.query(api.invMatches.list, {})).matches;
const labels = async () => (await list()).map((m) => m.label);
const queue = () => as.query(api.invQueue.state, {});
const call = async () => as.mutation(api.invQueue.callNext, { version: (await queue()).version });
const undo = async () => as.mutation(api.invQueue.undo, { version: (await queue()).version });
const teams = { red: [9981, 9982, 9983], blue: [9984, 9985, 9986] };
const six = [...teams.red, ...teams.blue];
const idOf = async (label: string) => (await list()).find((m) => m.label === label)!.id;

beforeEach(async () => {
  t = await setupWithEvent();
  as = (await staff(t, "organizer")).as;
  await t.run(async (ctx) => {
    for (let i = 0; i < 12; i++) {
      await ctx.db.insert("invTeams", {
        number: 9980 + i, name: `Team ${i}`, status: i === 11 ? "requested" : "accepted", requestedAt: 0, feeReceived: false, formsReceived: false, checkIn: "none",
      });
    }
  });
});

test("queuers and signed-out people can't touch the match list", async () => {
  await save(text(2));
  const id = await idOf("1");
  const queuer = (await staff(t, "queuer")).as;
  for (const [who, code] of [[queuer, /NOT_ALLOWED/], [t, /NOT_SIGNED_IN/]] as const) {
    await expect(who.query(api.invMatches.preview, { text: text(1) })).rejects.toThrow(code);
    await expect(who.query(api.invMatches.list, {})).rejects.toThrow(code);
    await expect(who.mutation(api.invMatches.save, { text: text(1), startOver: true })).rejects.toThrow(code);
    await expect(who.mutation(api.invMatches.add, { label: "9", ...teams })).rejects.toThrow(code);
    await expect(who.mutation(api.invMatches.edit, { id, label: "9", teams: six })).rejects.toThrow(code);
    await expect(who.mutation(api.invMatches.remove, { id })).rejects.toThrow(code);
  }
  expect(await labels()).toEqual(["1", "2"]);
});

describe("import", () => {
  test("preview shows problems and teams with no match, and saves nothing", async () => {
    const p = await as.query(api.invMatches.preview, { text: `${line(1)}\n${line(2, 9986)}` });
    expect(p.problems).toEqual([{ line: 2, message: "Team 9991 isn't on the accepted list. Check the number, or accept the team first." }]);
    expect((await as.query(api.invMatches.preview, { text: line(1) })).idle).toEqual([9980, 9987, 9988, 9989, 9990]);
    expect(await labels()).toEqual([]);
  });
  test("save checks again and refuses the whole list if anything is wrong", async () => {
    await save(text(2));
    expect(await save(`${line(1)}\n${line(1)}`)).toMatchObject({ status: "problems", problems: [{ line: 2 }] });
    expect(await labels()).toEqual(["1", "2"]);
  });
  test("replacing after queuing started needs a clear yes, then resets the queue and Undo", async () => {
    expect(await save(text(3))).toEqual({ status: "saved", count: 3 });
    expect(await save(text(4))).toEqual({ status: "saved", count: 4 });
    await call();
    await call();
    const { version } = await queue();
    expect(await save(text(5))).toEqual({ status: "started" });
    expect(await queue()).toMatchObject({ version, onField: { label: "1" } });
    expect(await save(text(5), true)).toEqual({ status: "saved", count: 5 });
    expect(await queue()).toMatchObject({ onField: null, queuing: null, finished: false, canUndo: false });
    // A phone still showing the old queue can't move the new one.
    expect((await as.mutation(api.invQueue.callNext, { version })).moved).toBe(false);
    await call();
    expect((await queue()).queuing!.label).toBe("1");
  });
});

describe("changing one match", () => {
  beforeEach(async () => {
    await save(text(6));
    for (let i = 0; i < 3; i++) await call(); // 1 played, 2 on the field, 3 queuing
  });
  test("refuses played, playing and queuing matches", async () => {
    expect((await list()).map((m) => [m.status, m.canEdit, m.canDelete])).toEqual([
      ["played", false, false], ["onField", false, false], ["queuing", false, false],
      ["later", true, true], ["later", true, true], ["later", true, true],
    ]);
    for (const label of ["1", "2", "3"]) {
      const id = await idOf(label);
      await expect(as.mutation(api.invMatches.edit, { id, label: "50", teams: six })).rejects.toThrow(/can't be changed/);
      await expect(as.mutation(api.invMatches.remove, { id })).rejects.toThrow(/can't be deleted/);
    }
    await expect(as.mutation(api.invMatches.add, { label: "50", ...teams, place: 3 })).rejects.toThrow(/Choose a later one/);
  });
  test("adds and deletes without moving the queue, and Undo still works", async () => {
    const { version } = await queue();
    await as.mutation(api.invMatches.add, { label: "Extra", ...teams, place: 4 });
    await as.mutation(api.invMatches.remove, { id: await idOf("5") });
    await as.mutation(api.invMatches.add, { label: "Q7", ...teams });
    expect((await list()).map((m) => [m.order, m.label])).toEqual([[1, "1"], [2, "2"], [3, "3"], [4, "Extra"], [5, "4"], [6, "6"], [7, "7"]]);
    expect(await queue()).toMatchObject({ onField: { label: "2" }, queuing: { label: "3" }, next: [{ label: "Extra" }, { label: "4" }, { label: "6" }] });
    // Places moved, so a jump chosen on an old screen does nothing.
    expect((await as.mutation(api.invQueue.jump, { version, to: 5 })).moved).toBe(false);
    for (let i = 0; i < 3; i++) expect((await undo()).moved).toBe(true);
    expect(await queue()).toMatchObject({ onField: null, queuing: null, canUndo: false });
  });
  test("after a jump, passed matches can be edited but not moved", async () => {
    await as.mutation(api.invQueue.jump, { version: (await queue()).version, to: 6 });
    expect((await list()).map((m) => [m.canEdit, m.canDelete])).toEqual([
      [false, false], [false, false], [true, false], [true, false], [true, false], [false, false],
    ]);
  });
  test("two people can fix different teams of one match", async () => {
    const id = await idOf("5");
    const match = async () => (await list()).find((m) => m.id === id)!;
    const [r1, , r3] = (await match()).red;
    const blue = (await match()).blue;
    await as.mutation(api.invMatches.edit, { id, teams: [null, 9987, null, null, null, null] });
    await as.mutation(api.invMatches.edit, { id, label: "5b" });
    expect(await match()).toMatchObject({ label: "5b", red: [r1, 9987, r3], blue });
  });
  test("edit keeps who is here, and checks the match like an import", async () => {
    const id = await idOf("5");
    await as.mutation(api.invQueue.setHere, { matchOrder: 5, team: 9981, here: true });
    await as.mutation(api.invQueue.setHere, { matchOrder: 5, team: 9982, here: true });
    await as.mutation(api.invMatches.edit, { id, label: "5", teams: [9981, 9987, 9983, ...teams.blue] });
    expect(await t.run(async (ctx) => (await ctx.db.get("invMatches", id))!.here)).toEqual([9981]);
    const edit = ({ red = teams.red, label = "5" }: { red?: number[]; label?: string }) => as.mutation(api.invMatches.edit, { id, label, teams: [...red, ...teams.blue] });
    await expect(edit({ label: "Match 4" })).rejects.toThrow(/already a Match 4/);
    await expect(edit({ red: [9981, 9982] })).rejects.toThrow(/three red teams/);
    await expect(edit({ red: [9981, 9982, 9984] })).rejects.toThrow(/both alliances/);
    await expect(edit({ red: [9981, 9982, 9991] })).rejects.toThrow(/accepted list/);
    await expect(edit({ red: [9981, 9982, NaN] })).rejects.toThrow(/isn't a team number/);
  });
});
