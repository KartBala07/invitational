import { beforeEach, describe, expect, test } from "vitest";
import { api, internal } from "../../convex/_generated/api";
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
    await expect(edit({ red: [9981, 9982] })).rejects.toThrow(/all six places/);
    await expect(edit({ red: [9981, 9982, 9984] })).rejects.toThrow(/both alliances/);
    await expect(edit({ red: [9981, 9982, 9991] })).rejects.toThrow(/accepted list/);
    await expect(edit({ red: [9981, 9982, NaN] })).rejects.toThrow(/isn't a team number/);
  });
});

describe("empty places", () => {
  const rows = "1,9981,-,9982,,,\n2,9981,9982,9983,,,\n3,9981,-,-,-,-,-\n4,9980,9981,9982,9983,9984,9985";
  const places = async () => (await list()).map((m) => [...m.red, ...m.blue]);
  const _ = null;
  const board = () => t.query(internal.invBoard.board, { now: Date.now() });
  test("import, queue, Undo and the TV keep every team in its place", async () => {
    expect(await save(rows)).toEqual({ status: "saved", count: 4 });
    const all = [[9981, _, 9982, _, _, _], [9981, 9982, 9983, _, _, _], [9981, _, _, _, _, _], [9980, 9981, 9982, 9983, 9984, 9985]];
    expect(await places()).toEqual(all);
    await call();
    const first = (await queue()).queuing!;
    expect([...first.red, ...first.blue].map((x) => x?.n ?? null)).toEqual(all[0]);
    expect((await board()).queuing).toEqual({ label: "1", red: [{ n: 9981, name: "Team 1" }, { n: 9982, name: "Team 2", place: 3 }], blue: [] });
    for (let i = 0; i < 5; i++) await call();
    expect(await queue()).toMatchObject({ onField: null, finished: true });
    for (let i = 0; i < 6; i++) expect((await undo()).moved).toBe(true);
    expect(await queue()).toMatchObject({ onField: null, queuing: null, finished: false, canUndo: false });
    expect(await places()).toEqual(all);
  });
  test.each([["1,,,,,,", /no teams/], ["1,9981,-,9981,,,", /twice/], ["1,9991,,,,,", /accepted list/]])("refuses %s", async (row, why) => {
    const result = await save(row);
    expect(result).toMatchObject({ status: "problems", problems: [{ line: 1, message: expect.stringMatching(why) as string }] });
    expect(await labels()).toEqual([]);
  });
  test("add and edit take blanks, and refuse an empty match", async () => {
    await as.mutation(api.invMatches.add, { label: "1", red: [_, 9982, _], blue: [] });
    expect(await places()).toEqual([[_, 9982, _, _, _, _]]);
    const id = await idOf("1");
    await as.mutation(api.invMatches.edit, { id, teams: [9981, _, _, _, _, 9986] });
    await as.mutation(api.invMatches.edit, { id, teams: [_, "empty", _, _, _, _] });
    expect(await places()).toEqual([[9981, _, _, _, _, 9986]]);
    await expect(as.mutation(api.invMatches.edit, { id, teams: ["empty", _, _, _, _, "empty"] })).rejects.toThrow(/no teams/);
    await expect(as.mutation(api.invMatches.add, { label: "2", red: [_, _, _], blue: [_, _, _] })).rejects.toThrow(/no teams/);
    await expect(as.mutation(api.invMatches.add, { label: "2", red: [1, 2, 3, 4], blue: [] })).rejects.toThrow(/three red places/);
  });
  test("a match added after the last one was called can be called too", async () => {
    await save("1,9981,,,,,");
    await call(); await call(); await call();
    expect((await queue()).finished).toBe(true);
    await as.mutation(api.invMatches.add, { label: "2", red: [9982, _, _], blue: [] });
    expect(await queue()).toMatchObject({ finished: false, next: [{ label: "2" }] });
    expect((await board()).phase).not.toBe("finished");
    expect((await call()).moved).toBe(true);
    expect(await queue()).toMatchObject({ queuing: { label: "2" }, next: [] });
  });
});

describe("changing a team in the match that's queuing", () => {
  const swap = (place: number, team: number | null, more: { version?: number; matchOrder?: number; who?: Person } = {}) => queue().then((q) =>
    (more.who ?? as).mutation(api.invQueue.changePlace, { version: more.version ?? q.version, matchOrder: more.matchOrder ?? 1, place, team }));
  const lineUp = async () => { const m = (await queue()).queuing!; return [...m.red, ...m.blue].map((x) => x && (x.here ? `${x.n} here` : x.n)); };
  let volunteer: Person;
  beforeEach(async () => {
    volunteer = (await staff(t, "queuer")).as;
    await save("1,9981,9982,,9984,,\n2,9981,9982,9983,,,");
    await call();
    for (const team of [9981, 9982]) await as.mutation(api.invQueue.setHere, { matchOrder: 1, team, here: true });
  });
  test("a volunteer can, only that team loses Here, and an old screen can't act", async () => {
    const { version } = await queue();
    expect(await swap(1, 9987, { who: volunteer })).toMatchObject({ moved: true, version: version + 1 });
    expect(await lineUp()).toEqual(["9981 here", 9987, null, 9984, null, null]);
    expect((await as.mutation(api.invQueue.callNext, { version })).moved).toBe(false);
    expect((await swap(0, null, { version })).moved).toBe(false);
    await swap(0, null);
    await swap(2, 9988);
    expect(await lineUp()).toEqual([null, 9987, 9988, 9984, null, null]);
    // A team that comes back has to be seen again.
    await swap(0, 9981);
    expect((await lineUp())[0]).toBe(9981);
    await undo();
    expect(await queue()).toMatchObject({ queuing: null, canUndo: false });
  });
  test("two people at once: one change goes in", async () => {
    const { version } = await queue();
    const results = await Promise.all([swap(0, 9987, { version }), swap(0, 9988, { version, who: volunteer })]);
    expect(results.map((r) => r.moved).sort()).toEqual([false, true]);
  });
  test("refuses a repeat, a stranger, an empty match, and any match that isn't queuing", async () => {
    await expect(swap(0, 9984)).rejects.toThrow(/both alliances/);
    await expect(swap(0, 9991)).rejects.toThrow(/accepted list/);
    for (const place of [-1, 6, 0.5]) await expect(swap(place, 9987)).rejects.toThrow(/six places/);
    await expect(swap(0, 9987, { matchOrder: 2 })).rejects.toThrow(/isn't queuing/);
    await swap(0, null); await swap(1, null);
    await expect(swap(3, null)).rejects.toThrow(/no teams/);
    await call(); // 1 on the field
    await expect(swap(0, 9987)).rejects.toThrow(/isn't queuing/);
    await call(); // 1 played
    await as.mutation(api.invQueue.jump, { version: (await queue()).version, to: 1 });
    await expect(swap(0, 9987)).rejects.toThrow(/already played/);
    await expect(t.mutation(api.invQueue.changePlace, { version: 0, matchOrder: 1, place: 0, team: null })).rejects.toThrow(/NOT_SIGNED_IN/);
  });
});
