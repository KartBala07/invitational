import { describe, expect, test } from "vitest";
import {
  dayZero, delayMinutes, delaySentence, projectDay, suggestions, trustedNow, type Block,
} from "../../convex/invLib/schedule";
import { DAY, MINUTE, dayBounds, zonedTime } from "../../convex/invLib/time";

const DATE = "2027-06-05";
const TZ = "America/Los_Angeles";
const ZERO = dayZero({ date: DATE, timeZone: TZ });
const at = (h: number, m = 0) => ZERO + (h * 60 + m) * MINUTE;
const block = (title: string, h: number, m: number, lengthMin: number, more: Partial<Block> = {}): Block =>
  ({ title, plannedStartMin: h * 60 + m, lengthMin, shortestMin: lengthMin, ...more });
/** "Lunch next 12:00-13:00" */
const show = (blocks: Block[], now: number) => projectDay(blocks, ZERO, now).map((b) => {
  const t = (ms: number) => new Date(ms - ZERO).toISOString().slice(11, 16);
  return `${b.title} ${b.state} ${t(b.expectedStart)}-${t(b.expectedEnd)}${b.missesMustEndBy ? ` misses by ${b.missesMustEndBy}` : ""}`;
});

const day = () => [
  block("Opening", 9, 0, 30),
  block("Matches", 9, 30, 150, { shortestMin: 120 }),
  block("Lunch", 12, 0, 60, { shortestMin: 30 }),
  block("Finals", 13, 0, 180, { shortestMin: 170 }),
  block("Awards", 16, 15, 30, { mustEndMin: 17 * 60 }),
];

describe("on time", () => {
  test("before the day, before the first block, and with no blocks, nothing is late", () => {
    for (const now of [ZERO - 30 * DAY, ZERO - 1, ZERO, at(8, 59)]) expect(delayMinutes(day(), ZERO, now)).toBe(0);
    expect(delayMinutes([], ZERO, at(12))).toBe(0);
    expect(projectDay([], ZERO, at(12))).toEqual([]);
  });
  test("the plan shows as written before the day and after it", () => {
    for (const now of [ZERO - 5 * DAY, ZERO + 5 * DAY]) {
      expect(show(day(), now)).toEqual([
        "Opening next 09:00-09:30", "Matches later 09:30-12:00", "Lunch later 12:00-13:00", "Finals later 13:00-16:00", "Awards later 16:15-16:45",
      ]);
    }
  });
  test("days after the event, unfinished blocks aren't late", () => {
    const b = day();
    b[0]!.startedAt = at(9);
    expect(delayMinutes(b, ZERO, ZERO + DAY)).toBe(0);
    expect(delayMinutes(b, ZERO, ZERO + 40 * DAY)).toBe(0);
  });
  test("starting early is on time, and later blocks still wait for their planned start", () => {
    const b = day();
    b[0]!.startedAt = at(8, 50);
    expect(delayMinutes(b, ZERO, at(9))).toBe(0);
    expect(show(b, at(9))[1]).toBe("Matches next 09:30-12:00");
  });
  test("once everything is done the delay is 0, however late it ended", () => {
    const b = day().map((x) => ({ ...x, startedAt: at(18), doneAt: at(19) }));
    expect(delayMinutes(b, ZERO, at(20))).toBe(0);
  });
});

describe("running late", () => {
  test("nothing started after the planned start counts as late, by whole minutes", () => {
    expect(delayMinutes(day(), ZERO, at(9) + 59_999)).toBe(0);
    expect(delayMinutes(day(), ZERO, at(9, 1))).toBe(1);
    expect(delayMinutes(day(), ZERO, at(9, 18))).toBe(18);
  });
  test("a 40-minute delay pushes the day, and the planned gap absorbs some of it", () => {
    const b = day();
    b[0]!.startedAt = at(9, 40);
    expect(delayMinutes(b, ZERO, at(9, 45))).toBe(40);
    expect(show(b, at(9, 45))).toEqual([
      "Opening running 09:40-10:10", "Matches next 10:10-12:40", "Lunch later 12:40-13:40", "Finals later 13:40-16:40",
      "Awards later 16:40-17:10 misses by 10",
    ]);
  });
  test("a big enough gap absorbs all of it", () => {
    const b = [block("A", 9, 0, 30, { startedAt: at(9, 20), doneAt: at(9, 50) }), block("B", 10, 0, 30)];
    expect(delayMinutes(b, ZERO, at(9, 50))).toBe(0);
    expect(show(b, at(9, 50))[1]).toBe("B next 10:00-10:30");
  });
  test("a running block that goes over ends no earlier than now", () => {
    const b = day();
    b[0]!.startedAt = at(9);
    expect(delayMinutes(b, ZERO, at(9, 30))).toBe(0);
    expect(delayMinutes(b, ZERO, at(9, 42))).toBe(12);
    expect(show(b, at(9, 42)).slice(0, 2)).toEqual(["Opening running 09:00-09:42", "Matches next 09:42-12:12"]);
  });
  test("finishing early catches up", () => {
    const b = day();
    Object.assign(b[0]!, { startedAt: at(9, 10), doneAt: at(9, 25) });
    expect(delayMinutes(b, ZERO, at(9, 26))).toBe(0);
  });
  test("it is never negative, at any minute of the day", () => {
    const b = day();
    Object.assign(b[0]!, { startedAt: at(8), doneAt: at(8, 10) });
    b[1]!.startedAt = at(8, 10);
    for (let m = 0; m < 24 * 60; m += 7) {
      const delay = delayMinutes(b, ZERO, ZERO + m * MINUTE);
      expect(delay).toBeGreaterThanOrEqual(0);
      expect(delay).toBeLessThan(24 * 60);
    }
  });
});

describe("must-end times", () => {
  test("exactly on time is fine; a minute over is a warning", () => {
    const b = [block("Awards", 16, 0, 30, { mustEndMin: 16 * 60 + 40 })];
    expect(show(b, at(16, 10))).toEqual(["Awards next 16:10-16:40"]);
    expect(show(b, at(16, 11))).toEqual(["Awards next 16:11-16:41 misses by 1"]);
  });
  test("a finished block no longer warns", () => {
    const b = [block("Awards", 16, 0, 30, { mustEndMin: 16 * 60 + 30, startedAt: at(17), doneAt: at(18) })];
    expect(show(b, at(18))).toEqual(["Awards done 17:00-18:00"]);
  });
});

describe("unusual orders", () => {
  test("a block passed over is skipped and stops pushing the day", () => {
    const b = day();
    b[1]!.startedAt = at(9, 30); // nobody pressed Start on Opening
    expect(delayMinutes(b, ZERO, at(10))).toBe(0);
    expect(show(b, at(10)).slice(0, 3)).toEqual(["Opening skipped 09:00-09:30", "Matches running 09:30-12:00", "Lunch next 12:00-13:00"]);
  });
  test("after going back to a skipped block, the ones after it count again", () => {
    const b = day();
    Object.assign(b[2]!, { startedAt: at(9), doneAt: at(9, 20) });
    expect(projectDay(b, ZERO, at(9, 20)).map((x) => x.state)).toEqual(["skipped", "skipped", "done", "next", "later"]);
    b[0]!.startedAt = at(9, 20);
    expect(projectDay(b, ZERO, at(9, 21)).map((x) => x.state)).toEqual(["running", "next", "done", "later", "later"]);
  });
  test("blocks out of order in the list are put in time order; ties keep the list's order", () => {
    const b = [block("C", 11, 0, 10), block("A1", 9, 0, 30), block("A2", 9, 0, 30)];
    expect(show(b, at(8))).toEqual(["A1 next 09:00-09:30", "A2 later 09:30-10:00", "C later 11:00-11:10"]);
  });
  test("a plan that overlaps itself isn't a delay", () => {
    const b = [block("A1", 9, 0, 30, { startedAt: at(9) }), block("A2", 9, 0, 30)];
    expect(delayMinutes(b, ZERO, at(9, 15))).toBe(0);
    Object.assign(b[0]!, { doneAt: at(9, 30) });
    expect(delayMinutes(b, ZERO, at(9, 30))).toBe(0);
    expect(delayMinutes(b, ZERO, at(9, 35))).toBe(5);
  });
  test("starting one of two tied blocks doesn't skip the other", () => {
    const b = [block("A1", 9, 0, 30), block("A2", 9, 0, 30, { startedAt: at(9) })];
    expect(projectDay(b, ZERO, at(9, 5)).map((x) => x.state)).toEqual(["next", "running"]);
  });
  test("starts from a rehearsal on another day don't count", () => {
    const b = day();
    Object.assign(b[0]!, { startedAt: at(9) - 7 * DAY, doneAt: at(10) - 7 * DAY });
    b[1]!.startedAt = at(10) - 7 * DAY;
    expect(show(b, at(8)).slice(0, 2)).toEqual(["Opening next 09:00-09:30", "Matches later 09:30-12:00"]);
    expect(delayMinutes(b, ZERO, at(9, 5))).toBe(5);
  });
});

describe("days the clocks change", () => {
  test.each(["2027-03-14", "2027-11-07", "2027-06-05"])("9:00 AM on %s is 9:00 AM on the wall", (date) => {
    const zero = dayZero({ date, timeZone: TZ });
    const nine = zonedTime(date, 9 * 60, TZ);
    expect(projectDay([block("A", 9, 0, 30)], zero, zero)[0]!.expectedStart).toBe(nine);
    expect(delayMinutes([block("A", 9, 0, 30)], zero, nine)).toBe(0);
    expect(delayMinutes([block("A", 9, 0, 30)], zero, nine + 18 * MINUTE)).toBe(18);
  });
  test("on other days it is plain midnight", () => {
    expect(ZERO).toBe(dayBounds(DATE, TZ).startsAt);
  });
});

describe("ways to catch up", () => {
  const list = (b: Block[], now: number) => suggestions(b, ZERO, now).map((s) => `${b[s.index]!.title} ${s.fromMin}>${s.toMin} saves ${s.savesMin}`);
  test("none when on time, off the day, or when nothing can be shorter", () => {
    expect(list(day(), at(9))).toEqual([]);
    expect(list(day(), ZERO - DAY)).toEqual([]);
    expect(list([block("A", 9, 0, 30), block("B", 9, 30, 30)], at(9, 20))).toEqual([]);
  });
  test("a 40-minute delay: never below the shortest, most useful first", () => {
    const b = day();
    b[0]!.startedAt = at(9, 40);
    expect(list(b, at(9, 45))).toEqual(["Matches 150>120 saves 30", "Lunch 60>30 saves 30", "Finals 180>170 saves 10"]);
  });
  test("never shortens by more than the delay, or a block that runs or is done", () => {
    const b = day();
    Object.assign(b[0]!, { startedAt: at(9, 10), shortestMin: 5 });
    expect(list(b, at(9, 10))).toEqual(["Matches 150>140 saves 10", "Lunch 60>50 saves 10"]); // the gap after Finals absorbs the rest
  });
  test("no suggestion where a planned gap already absorbs it", () => {
    const b = [block("A", 9, 0, 60, { shortestMin: 30 }), block("B", 11, 0, 30)];
    expect(list(b, at(9, 20))).toEqual([]);
  });
  test("a last block can be shortened to make its must-end time", () => {
    const b = [block("Awards", 16, 0, 60, { shortestMin: 20, mustEndMin: 17 * 60 + 5 })];
    expect(list(b, at(16, 15))).toEqual(["Awards 60>45 saves 15"]);
  });
  test("using them in turn brings the day back", () => {
    const b = day();
    b[0]!.startedAt = at(9, 40);
    for (let i = 0; i < 10; i++) {
      const s = suggestions(b, ZERO, at(9, 45))[0];
      if (!s) break;
      b[s.index]!.lengthMin = s.toMin;
    }
    expect(suggestions(b, ZERO, at(9, 45))).toEqual([]);
    expect(show(b, at(9, 45)).slice(2)).toEqual(["Lunch later 12:10-13:00", "Finals later 13:00-16:00", "Awards later 16:15-16:45"]);
  });
});

test("the sentence", () => {
  expect([0, 1, 18].map(delaySentence)).toEqual(["On time", "1 minute behind", "18 minutes behind"]);
});
test("a page clock more than a day out is not believed", () => {
  expect(trustedNow(1000, 2000)).toBe(1000);
  for (const odd of [NaN, Infinity, 5 * DAY, -5 * DAY]) expect(trustedNow(odd, 2000)).toBe(2000);
});
