import { beforeEach, describe, expect, test } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import { MAX_STEPS } from "../../convex/invQueue";
import { setup, setupWithEvent, staff, type T } from "./setup";

type Person = Awaited<ReturnType<typeof staff>>["as"];
let t: T;
let as: Person;

async function addMatches(t: T, count: number) {
  await t.run(async (ctx) => {
    for (let i = 0; i < 12; i++) {
      await ctx.db.insert("invTeams", {
        number: 9980 + i, name: `Team ${i}`, status: "accepted", requestedAt: 0, feeReceived: true, formsReceived: true, checkIn: "none",
        notes: "secret note", needs: "secret need",
      });
    }
    for (let i = 1; i <= count; i++) {
      const team = (k: number) => 9980 + ((i * 5 + k) % 12);
      await ctx.db.insert("invMatches", { order: i, label: String(i), red: [team(0), team(1), team(2)], blue: [team(3), team(4), team(5)], here: [], skipped: false });
    }
  });
}
const see = async (who = as) => {
  const s = await who.query(api.invQueue.state, {});
  return { version: s.version, at: [s.onField?.order, s.queuing?.order, s.finished] as const, canUndo: s.canUndo };
};
const call = async (who = as) => who.mutation(api.invQueue.callNext, { version: (await see()).version });
/** Everything a queue step can change, apart from the version. */
const snapshot = () => t.run(async (ctx) => ({
  queue: (await ctx.db.query("invQueue").collect()).map((q) => [q.onField ?? null, q.queuing ?? null, q.finished]),
  skipped: (await ctx.db.query("invMatches").collect()).filter((m) => m.skipped).map((m) => m.order),
  steps: (await ctx.db.query("invQueueSteps").collect()).length,
}));

beforeEach(async () => {
  t = await setupWithEvent();
  as = (await staff(t, "queuer")).as;
});

describe("two taps at the same moment", () => {
  beforeEach(async () => {
    await addMatches(t, 10);
    await call();
    await call();
  });
  test("call next moves one match and tells the other person", async () => {
    const other = (await staff(t, "queuer")).as;
    const { version } = await see();
    const results = await Promise.all([as, other].map((p) => p.mutation(api.invQueue.callNext, { version })));
    expect(results.map((r) => r.moved).sort()).toEqual([false, true]);
    expect(results.find((r) => !r.moved)!.message).toBe("Someone else already called Match 3.");
    expect((await see()).at).toEqual([2, 3, false]);
  });
  test("so do skip, undo and jump", async () => {
    const both = async (tap: (version: number) => Promise<{ moved: boolean }>) => {
      const { version } = await see();
      const results = await Promise.all([tap(version), tap(version)]);
      expect(results.filter((r) => r.moved)).toHaveLength(1);
      expect((await see()).version).toBe(version + 1);
    };
    await both((version) => as.mutation(api.invQueue.skip, { version }));
    expect((await see()).at).toEqual([1, 3, false]);
    await both((version) => as.mutation(api.invQueue.undo, { version }));
    expect((await see()).at).toEqual([1, 2, false]);
    await both((version) => as.mutation(api.invQueue.jump, { version, to: 7 }));
    expect((await see()).at).toEqual([1, 7, false]);
  });
  test("the very first tap of the day too", async () => {
    t = await setupWithEvent();
    as = (await staff(t, "queuer")).as;
    await addMatches(t, 3);
    const results = await Promise.all([0, 0].map((version) => as.mutation(api.invQueue.callNext, { version })));
    expect(results.filter((r) => r.moved)).toHaveLength(1);
    expect((await see()).at).toEqual([undefined, 1, false]);
  });
});

test("a 60-match day runs to the end and undoes back to the start", async () => {
  await addMatches(t, 60);
  const seen: Awaited<ReturnType<typeof snapshot>>[] = [];
  for (let i = 0; i < 62; i++) {
    seen.push(await snapshot());
    expect((await call()).moved).toBe(true);
  }
  expect((await see()).at).toEqual([undefined, undefined, true]);
  expect(await call()).toMatchObject({ moved: false, message: "Every match has been called." });
  for (const before of seen.reverse()) {
    expect((await as.mutation(api.invQueue.undo, { version: (await see()).version })).moved).toBe(true);
    // Before the first tap of all there is no saved queue, which means the same as an empty one.
    expect(await snapshot()).toEqual(before.queue.length > 0 ? before : { ...before, queue: [[null, null, false]] });
  }
  expect(await see()).toMatchObject({ at: [undefined, undefined, false], canUndo: false });
  expect((await as.mutation(api.invQueue.undo, { version: (await see()).version })).message).toBe("There's nothing to undo.");
}, 60_000);

test("skip and jump change the skipped flag, and Undo puts it back", async () => {
  await addMatches(t, 5);
  await call();
  const step = async (name: "skip" | "undo") => as.mutation(api.invQueue[name], { version: (await see()).version });
  await step("skip");
  expect(await snapshot()).toMatchObject({ queue: [[null, 2, false]], skipped: [1] });
  await as.mutation(api.invQueue.jump, { version: (await see()).version, to: 1 });
  expect(await snapshot()).toMatchObject({ queue: [[null, 1, false]], skipped: [] });
  await step("undo");
  expect(await snapshot()).toMatchObject({ queue: [[null, 2, false]], skipped: [1] });
  await step("undo");
  expect(await snapshot()).toMatchObject({ queue: [[null, 1, false]], skipped: [] });
});

test("undo history stays bounded", async () => {
  await addMatches(t, 5);
  await t.run(async (ctx) => {
    const by = (await ctx.db.query("invUsers").first())!._id;
    await ctx.db.insert("invQueue", { key: "queue", version: MAX_STEPS, queuing: 1, finished: false, updatedAt: 0 });
    for (let version = 1; version <= MAX_STEPS; version++) {
      await ctx.db.insert("invQueueSteps", { version, action: "jump", before: { queuing: 2, finished: false }, by, at: 0 });
    }
  });
  await call();
  await call();
  expect((await snapshot()).steps).toBe(MAX_STEPS);
});

test("Here says what is true, so a double tap is harmless and the queue version stays put", async () => {
  await addMatches(t, 3);
  await call();
  const before = await see();
  const team = (await as.query(api.invQueue.state, {})).queuing!.red[0]!.n;
  const here = (value: boolean, n = team) => as.mutation(api.invQueue.setHere, { matchOrder: 1, team: n, here: value });
  await Promise.all([here(true), here(true)]);
  expect((await as.query(api.invQueue.state, {})).queuing!.red.map((x) => x?.here)).toEqual([true, false, false]);
  expect((await see()).version).toBe(before.version);
  await here(false);
  await here(false);
  expect((await as.query(api.invQueue.state, {})).queuing!.red[0]!.here).toBe(false);
  await expect(here(true, 9999)).rejects.toThrow(/isn't in this match/);
});

test("signed-out people can't see or change the queue", async () => {
  await addMatches(t, 3);
  await expect(t.query(api.invQueue.state, {})).rejects.toThrow(/NOT_SIGNED_IN/);
  await expect(t.query(api.invQueue.choices, {})).rejects.toThrow(/NOT_SIGNED_IN/);
  for (const name of ["callNext", "skip", "undo"] as const) {
    await expect(t.mutation(api.invQueue[name], { version: 0 })).rejects.toThrow(/NOT_SIGNED_IN/);
  }
  await expect(t.mutation(api.invQueue.jump, { version: 0, to: 2 })).rejects.toThrow(/NOT_SIGNED_IN/);
  await expect(t.mutation(api.invQueue.setHere, { matchOrder: 1, team: 9985, here: true })).rejects.toThrow(/NOT_SIGNED_IN/);
});

describe("the TV board", () => {
  const board = (now = Date.UTC(2027, 0, 15, 20)) => t.query(internal.invBoard.board, { now });
  const BOARD = ["announcement", "build", "delayMin", "eventName", "next", "now", "onField", "phase", "queuing", "utcOffsetMin"];

  test("has exactly the allowed keys at every level", async () => {
    await addMatches(t, 12);
    await call();
    await call();
    const b = await board();
    expect(Object.keys(b).sort()).toEqual(BOARD);
    for (const m of [b.onField!, b.queuing!, ...b.next]) {
      expect(Object.keys(m).sort()).toEqual(["blue", "label", "red"]);
      expect([m.red.length, m.blue.length]).toEqual([3, 3]);
      for (const team of [...m.red, ...m.blue]) expect(Object.keys(team).sort()).toEqual(["n", "name"]);
    }
    expect(JSON.stringify(b)).not.toMatch(/secret|Test queuer|;inv/);
    expect(b).toMatchObject({ build: "dev", phase: "running", utcOffsetMin: -480, onField: { label: "1" }, queuing: { label: "2" } });
    expect(b.next.map((m) => m.label)).toEqual(["3", "4", "5", "6", "7", "8"]);
  });
  test("waits before the start, leaves out skipped matches, and finishes", async () => {
    await addMatches(t, 3);
    expect(await board()).toMatchObject({ phase: "waiting", queuing: null, next: [{ label: "1" }, { label: "2" }, { label: "3" }] });
    await call();
    await as.mutation(api.invQueue.skip, { version: (await see()).version });
    expect(await board()).toMatchObject({ queuing: { label: "2" }, next: [{ label: "3" }] });
    for (let i = 0; i < 3; i++) await call();
    expect(await board()).toMatchObject({ phase: "finished", onField: null, queuing: null, next: [] });
  });
  test("shows a name only for accepted teams", async () => {
    await t.run(async (ctx) => {
      await ctx.db.insert("invTeams", {
        number: 9990, name: "unchecked text", status: "requested", requestedAt: 0, feeReceived: false, formsReceived: false, checkIn: "none",
      });
      await ctx.db.insert("invMatches", { order: 1, label: "1", red: [9990, 9991, 9992], blue: [9993, 9994, 9995], here: [], skipped: false });
    });
    expect((await board()).next[0]!.red).toEqual([{ n: 9990, name: "" }, { n: 9991, name: "" }, { n: 9992, name: "" }]);
  });
  test("still answers before the event exists", async () => {
    t = setup();
    const b = await board();
    expect(Object.keys(b).sort()).toEqual(BOARD);
    expect(b).toMatchObject({ phase: "waiting", onField: null, queuing: null, next: [], delayMin: 0, announcement: null });
  });
});

describe("going back to a skipped match", () => {
  const queue = async () => {
    const s = await as.query(api.invQueue.state, {});
    return { onField: s.onField?.label, queuing: s.queuing?.label, next: s.next.map((m) => m.label), finished: s.finished };
  };
  const step = async (kind: "skip" | "undo") => as.mutation(api.invQueue[kind], { version: (await see()).version });
  const jumpTo = async (to: number) => as.mutation(api.invQueue.jump, { version: (await see()).version, to });
  test("never brings back matches that were already played, and Undo takes it all back", async () => {
    await addMatches(t, 7);
    for (let i = 0; i < 3; i++) await call(); // 2 on the field, 3 queuing
    await step("skip");
    await call(); // 4 on the field, 5 queuing
    const before = await snapshot();
    await jumpTo(3);
    expect(await queue()).toEqual({ onField: "4", queuing: "3", next: ["5", "6", "7"], finished: false });
    const board = await t.query(internal.invBoard.board, { now: Date.now() });
    expect(board.next.map((m) => m.label)).not.toContain("4");
    await call();
    expect(await queue()).toEqual({ onField: "3", queuing: "5", next: ["6", "7"], finished: false });
    await step("undo");
    await step("undo");
    expect(await snapshot()).toEqual(before);
    expect(await queue()).toEqual({ onField: "4", queuing: "5", next: ["6", "7"], finished: false });
  });
  test("a jump ahead doesn't forget the matches it passed over", async () => {
    await addMatches(t, 5);
    await call();
    await call(); // 1 on the field, 2 queuing
    await jumpTo(4);
    expect(await queue()).toMatchObject({ queuing: "4", next: ["5", "2", "3"] });
    const called: (string | undefined)[] = [];
    for (let i = 0; !(await queue()).finished && i < 10; i++) { called.push((await queue()).queuing); await call(); }
    expect(called).toEqual(["4", "5", "2", "3", undefined]);
    expect((await as.query(api.invQueue.choices, {})).every((m) => m.played)).toBe(true);
  });
  test("after the last match, plays only the skipped one and finishes again", async () => {
    await addMatches(t, 5);
    for (let i = 0; i < 2; i++) await call();
    await step("skip"); // match 2
    while (!(await queue()).finished) await call();
    await jumpTo(2);
    expect(await queue()).toMatchObject({ onField: undefined, queuing: "2", next: [] });
    await call();
    await call();
    expect(await queue()).toMatchObject({ finished: true });
    expect((await as.query(api.invQueue.choices, {})).map((m) => m.played)).toEqual(Array(5).fill(true));
  });
});
