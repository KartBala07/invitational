import { describe, expect, test } from "vitest";
import { callNext, jump, nextAfter, notStarted, playedOrders, skip, undoOf, usedThrough, type QueueMatch, type QueueState, type Step, type StepAction } from "../../convex/invLib/queue";

const day = (count: number, skipped: number[] = [], played: number[] = []): QueueMatch[] =>
  Array.from({ length: count }, (_, i) => ({ order: i + 1, skipped: skipped.includes(i + 1), played: played.includes(i + 1) }));
const start: QueueState = { finished: false };
function after(step: Step) {
  if (!step.ok) throw new Error(step.message);
  return step.after;
}

describe("call next", () => {
  test("queues match 1, moves along, sends the last one, then finishes", () => {
    const seen: QueueState[] = [];
    let q = start;
    for (let i = 0; i < 5; i++) seen.push((q = after(callNext(q, day(3, [], [...playedOrders(q, seen)])))));
    expect(seen).toEqual([
      { queuing: 1, finished: false }, { onField: 1, queuing: 2, finished: false }, { onField: 2, queuing: 3, finished: false },
      { onField: 3, finished: false }, { finished: true },
    ]);
    expect(callNext(q, day(3, [], [1, 2, 3])).ok).toBe(false);
  });
  test("passes over skipped matches and refuses an empty list", () => {
    expect(after(callNext(start, day(3, [1])))).toEqual({ queuing: 2, finished: false });
    expect(after(callNext({ onField: 1, queuing: 2, finished: false }, day(4, [3])))).toEqual({ onField: 2, queuing: 4, finished: false });
    expect(callNext(start, []).ok).toBe(false);
  });
});

describe("skip", () => {
  test("marks the queuing match, queues the next, leaves the field alone", () => {
    expect(skip({ onField: 1, queuing: 2, finished: false }, day(3))).toEqual({
      ok: true, after: { onField: 1, queuing: 3, finished: false }, setSkipped: { order: 2, skipped: true },
    });
    expect(after(skip({ onField: 2, queuing: 3, finished: false }, day(3, [], [1])))).toEqual({ onField: 2, finished: false });
    expect(skip(start, day(3)).ok).toBe(false);
  });
  test("never queues the match that is on the field, and never looks like a fresh day", () => {
    expect(after(skip({ onField: 4, queuing: 3, finished: false }, day(5)))).toEqual({ onField: 4, queuing: 5, finished: false });
    expect(after(skip({ queuing: 1, finished: false }, day(1)))).toEqual({ finished: true });
  });
});

describe("jump", () => {
  const q = { onField: 1, queuing: 2, finished: false };
  test("queues the chosen match, un-skips it, leaves the field alone", () => {
    expect(jump(q, day(5), 4)).toEqual({ ok: true, after: { onField: 1, queuing: 4, finished: false } });
    expect(jump(q, day(5, [4]), 4)).toMatchObject({ after: { onField: 1, queuing: 4 }, setSkipped: { order: 4, skipped: false } });
    expect(after(jump({ finished: true }, day(5), 3))).toEqual({ queuing: 3, finished: false });
  });
  test("refuses a missing, queuing or playing match", () => {
    for (const to of [9, 0, 1.5, NaN, 2, 1]) expect(jump(q, day(5), to).ok).toBe(false);
  });
});

test("any mix of steps can be undone exactly, back to the start", () => {
  let random = 7;
  const roll = (n: number) => (random = (random * 1103515245 + 12345) % 2147483648) % n;
  const matches = day(20);
  const flags = () => matches.map((m) => m.skipped);
  const set = (c?: { order: number; skipped: boolean }) => { if (c) matches[c.order - 1]!.skipped = c.skipped; };
  const past: { action: StepAction; before: QueueState; skippedOrder?: number; flags: boolean[] }[] = [];
  let q = start;
  for (let i = 0; i < 400; i++) {
    const action = (["call", "skip", "jump"] as const)[roll(3)]!;
    const step = action === "call" ? callNext(q, matches) : action === "skip" ? skip(q, matches) : jump(q, matches, roll(20) + 1);
    if (!step.ok) continue;
    past.push({ action, before: q, skippedOrder: step.setSkipped?.order, flags: flags() });
    set(step.setSkipped);
    q = step.after;
    expect(q.queuing === undefined || q.queuing !== q.onField).toBe(true);
    expect(q.finished && (q.onField ?? q.queuing) !== undefined).toBe(false);
    expect(notStarted(q)).toBe(false);
  }
  expect(past.length).toBeGreaterThan(200);
  for (const step of past.reverse()) {
    const change = undoOf(step);
    set(change.setSkipped);
    q = change.after;
    expect(q).toEqual(step.before);
    expect(flags()).toEqual(step.flags);
  }
  expect(notStarted(q)).toBe(true);
});

test("knows which matches were played and how far queuing has gone", () => {
  const past = [start, { queuing: 1, finished: false }, { onField: 1, queuing: 2, finished: false }, { onField: 1, queuing: 9, finished: false }];
  const q = { onField: 9, queuing: 3, finished: false };
  expect([...playedOrders(q, past)]).toEqual([1]);
  expect(usedThrough(q, past)).toBe(9);
  expect(usedThrough(start, [])).toBe(0);
  expect(nextAfter(day(3, [2]), 1)).toBe(3);
});

describe("matches added as the day goes", () => {
  test("one added after the last was called queues next, and the one on the field stays", () => {
    const q = { onField: 2, finished: false };
    expect(callNext(q, day(3, [], [1]))).toEqual({ ok: true, after: { onField: 2, queuing: 3, finished: false } });
    expect(after(callNext(q, day(2, [], [1])))).toEqual({ finished: true });
  });
  test("one added after everything was played can be called", () => {
    expect(after(callNext({ finished: true }, day(3, [], [1, 2])))).toEqual({ queuing: 3, finished: false });
    expect(callNext({ finished: true }, day(3, [3], [1, 2])).ok).toBe(false);
  });
});
