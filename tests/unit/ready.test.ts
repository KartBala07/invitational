import { expect, test } from "vitest";
import { busyTeams, byTurn, nextNumber, playedCounts, suggest } from "../../convex/invLib/ready";

const match = (order: number, red: (number | null)[], skipped = false) => ({ order, label: String(order), red, blue: [null, null, null], skipped });
const turn = (number: number, played: number, readyAt: number, busy = false) => ({ number, played, readyAt, busy });

test("fewest matches first, then the longest wait, then the number", () => {
  const teams = [turn(9981, 1, 5), turn(9982, 0, 90), turn(9983, 0, 10), turn(9985, 1, 5), turn(9984, 1, 1)];
  expect([...teams].sort(byTurn).map((t) => t.number)).toEqual([9983, 9982, 9984, 9981, 9985]);
  expect(suggest(teams)).toEqual([9983, 9982, 9984, 9981, 9985]);
});
test("suggests six at most, and nobody who is busy", () => {
  const teams = Array.from({ length: 9 }, (_, i) => turn(9980 + i, 0, i, i < 2));
  expect(suggest(teams)).toEqual([9982, 9983, 9984, 9985, 9986, 9987]);
  expect(suggest([])).toEqual([]);
});
test("a match counts once it's on the field, and only for the teams in it", () => {
  const matches = [match(1, [9981, null, 9982]), match(2, [9981, 9983, null]), match(3, [9984, null, null]), match(4, [9985, null, null], true)];
  const counts = playedCounts(matches, { onField: 2, queuing: 3, played: [1] });
  expect(Object.fromEntries(counts)).toEqual({ 9981: 2, 9982: 1, 9983: 1 });
  // Played, then called again: still one.
  expect(playedCounts(matches, { onField: 1, played: [1] }).get(9982)).toBe(1);
});
test("says what each team is busy with, the soonest first", () => {
  const matches = [match(1, [9981]), match(2, [9982, 9981]), match(3, [9983]), match(4, [9983, 9984]), match(5, [9985], true)];
  expect(Object.fromEntries(busyTeams(matches, { onField: 2, queuing: 3, played: [1] }))).toEqual({
    9981: { where: "onField", label: "2" }, 9982: { where: "onField", label: "2" }, 9983: { where: "queuing", label: "3" }, 9984: { where: "coming", label: "4" },
  });
});
test("the next number follows the highest one", () => {
  expect([nextNumber([]), nextNumber(["1", "7", "Final 12", "3"]), nextNumber(["99999999999999999999"])]).toEqual(["1", "8", "1"]);
});
