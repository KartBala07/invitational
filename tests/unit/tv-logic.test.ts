import { describe, expect, test } from "vitest";
import type { Board } from "../../convex/invLib/board";
import {
  byPlace, clockText, delayText, isStale, isUnpaired, matchTitle, nextWait, pageAt, paginate, parseBoard, shiftAt, shouldReload, siteAddress, SHIFT_MS,
} from "../../tv/logic";

const board: Board = {
  build: "b1", now: Date.UTC(2027, 1, 6, 21, 42), utcOffsetMin: -480, eventName: "Citrus Invitational", phase: "running",
  onField: { label: "24", red: [], blue: [] }, queuing: { label: "25", red: [{ n: 9991, name: "Test Lemons" }], blue: [] },
  next: [], delayMin: 18, announcement: null,
};
const change = (fields: object) => JSON.stringify({ ...board, ...fields });

describe("parseBoard", () => {
  test("keeps a good board and drops fields it doesn't know", () => {
    expect(parseBoard(JSON.stringify(board))).toEqual(board);
    expect(parseBoard(change({ extra: "x" }))).toEqual(board);
  });
  test.each([
    "", "<html>Sign in to Wi-Fi</html>", "null", "[]", "5", "{}", change({ build: 1 }), change({ now: "1" }), change({ now: null }),
    change({ utcOffsetMin: 99999 }), change({ phase: "paused" }), change({ next: null }), change({ next: [null] }), change({ next: [{ label: "1" }] }),
    change({ queuing: undefined }), change({ queuing: { label: "1", red: [{ n: "1", name: "x" }], blue: [] } }), change({ onField: [] }),
    change({ announcement: {} }), change({ queuing: { label: "1", red: [null], blue: [] } }), change({ delayMin: null }),
  ])("refuses %s", (text) => { expect(parseBoard(text)).toBeNull(); });
});

test("only our own 401 unpairs the TV", () => {
  expect(isUnpaired(401, '{"error":"unpaired"}')).toBe(true);
  expect(isUnpaired(401, "<html>Sign in</html>")).toBe(false);
  expect(isUnpaired(500, '{"error":"unpaired"}')).toBe(false);
});

test("waits 3 seconds, then backs off to 15 with jitter", () => {
  expect(nextWait(0, 0.5)).toBe(3000);
  expect([1, 2, 3, 4, 5, 1000].map((n) => nextWait(n, 1))).toEqual([3000, 6000, 12000, 15000, 15000, 15000]);
  expect(nextWait(9, 0)).toBe(12000);
});

test("is stale after ten seconds, or when nothing has arrived", () => {
  expect(isStale(20000, 10000)).toBe(false);
  expect(isStale(20001, 10000)).toBe(true);
  expect(isStale(0, null)).toBe(true);
});

test("clock uses the event's offset", () => {
  expect(clockText(board.now, -480)).toBe("1:42 PM");
  expect(clockText(Date.UTC(2027, 1, 6, 8, 5), -480)).toBe("12:05 AM");
  expect(clockText(Date.UTC(2027, 1, 6, 20, 0), -480)).toBe("12:00 PM");
  expect(clockText(Date.UTC(2027, 1, 6, 20, 0), 330)).toBe("1:30 AM");
});

test("words", () => {
  expect([18, 1, 0.4, 0, -5].map(delayText)).toEqual(["18 min behind", "1 min behind", "On time", "On time", "On time"]);
  expect(["25", "Quarterfinal 2", " 7A"].map(matchTitle)).toEqual(["Match 25", "Quarterfinal 2", "Match 7A"]);
});

test("pages hold as many as fit, in order, and switch every 8 seconds", () => {
  expect(paginate([10, 10, 10], 30)).toEqual([0]);
  expect(paginate([10, 10, 10], 29)).toEqual([0, 2]);
  expect(paginate([50, 10, 50], 30)).toEqual([0, 1, 2]); // too wide still gets a page of its own
  expect(paginate([], 30)).toEqual([0]);
  expect([0, 7999, 8000, 16000, 24000].map((t) => pageAt(t, 3))).toEqual([0, 0, 1, 2, 0]);
  expect(pageAt(99999, 0)).toBe(0);
});

test("the picture moves a few pixels every few minutes", () => {
  const seen = Array.from({ length: 9 }, (_, i) => shiftAt(i * SHIFT_MS));
  expect(new Set(seen.map((s) => `${s.x},${s.y}`)).size).toBe(9);
  expect(seen.every((s) => Math.abs(s.x) <= 4 && Math.abs(s.y) <= 4)).toBe(true);
});

test("reloads once per new build, never in the first five minutes", () => {
  const ok = { first: "a", build: "b", alreadyTried: [], upFor: 300000 };
  expect(shouldReload(ok)).toBe(true);
  expect(shouldReload({ ...ok, build: "a" })).toBe(false);
  expect(shouldReload({ ...ok, first: null })).toBe(false);
  expect(shouldReload({ ...ok, alreadyTried: ["b"] })).toBe(false);
  expect(shouldReload({ ...ok, upFor: 299999 })).toBe(false);
});

test("the address to sign in at includes the folder the site is in", () => {
  for (const page of ["/tv", "/TV/", "/tv.html"]) expect(siteAddress("example.com", page)).toBe("example.com");
  for (const page of ["/invitational/tv", "/invitational/tv/", "/invitational/tv.html"]) expect(siteAddress("example.github.io", page)).toBe("example.github.io/invitational");
});

test("a board keeps each team's place, and ignores a place that makes no sense", () => {
  const queuing = { label: "25", red: [{ n: 1, name: "" }, { n: 3, name: "", place: 3 }], blue: [] };
  expect(parseBoard(change({ queuing }))!.queuing).toEqual(queuing);
  expect(parseBoard(change({ queuing: { ...queuing, red: [{ n: 1, name: "", place: 9 }] } }))!.queuing!.red).toEqual([{ n: 1, name: "" }]);
  expect(byPlace(queuing.red).map((t) => t && t.n)).toEqual([1, null, 3]);
  expect(byPlace([])).toEqual([null, null, null]);
});
