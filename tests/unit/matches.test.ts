import { describe, expect, test } from "vitest";
import { MAX_IMPORT_CHARS, cleanLabel, matchName, readMatches } from "../../convex/invLib/matches";

const accepted = new Set(Array.from({ length: 12 }, (_, i) => 9980 + i));
const read = (text: string) => readMatches(text, accepted);
const one = { label: "12", red: [9981, 9982, 9983], blue: [9984, 9985, 9986] };

describe("reading a match list", () => {
  test.each([
    "12,9981,9982,9983,9984,9985,9986",
    "12\t9981\t9982\t9983\t9984\t9985\t9986",
    "12 9981 9982  9983 9984 9985 9986",
    "Match 12 9981 9982 9983 9984 9985 9986",
    "Match 12, 9981, 9982, 9983, 9984, 9985, 9986",
    "Q12 9981 9982 9983 9984 9985 9986",
    "qm 012; 9981 9982 9983; 9984 9985 9986",
    '"Match 12","9981","9982","9983","9984","9985","9986",,',
    "\ufeffMatch,Red 1,Red 2,Red 3,Blue 1,Blue 2,Blue 3\r\n\r\n12,9981,9982,9983,9984,9985,9986\r\n",
    "match,r1,r2,r3,b1,b2,b3\n12,9981,9982,9983,9984,9985,9986",
    "Match Red1 Red2 Red3 Blue1 Blue2 Blue3\n12 9981 9982 9983 9984 9985 9986",
  ])("%j", (text) => {
    expect(read(text)).toEqual({ matches: [one], problems: [], more: 0 });
  });
  test("keeps a match's own name", () => {
    expect(read("Final 1 9981 9982 9983 9984 9985 9986").matches[0]!.label).toBe("Final 1");
    expect(read("Third place,9981,9982,9983,9984,9985,9986").matches[0]!.label).toBe("Third place");
    expect([matchName("12"), matchName("Final 1")]).toEqual(["Match 12", "Final 1"]);
    expect(cleanLabel("x".repeat(21)).ok).toBe(false);
  });
});

describe("problems, in words, with line numbers", () => {
  test.each([
    ["1,9981,9982,9983,9984,9985", "Match 1 has 5 teams. It needs six: three red, then three blue."],
    ["1,9981,9982,9983,,9985,9986", "Match 1 has 5 teams. It needs six: three red, then three blue."],
    ["1,9981,9982,9983,9984,9985,9986,9987", "Match 1 has 7 teams. It needs six: three red, then three blue."],
    ["1,9981,9981,9983,9984,9985,9986", "Team 9981 is in Match 1 twice."],
    ["1,9981,9982,9983,9981,9985,9986", "Team 9981 is on both alliances in Match 1."],
    ["1,9999,9982,9983,9984,9985,9986", "Team 9999 isn't on the accepted list. Check the number, or accept the team first."],
    ["1,0,9982,9983,9984,9985,9986", "0 isn't a team number."],
    ["1,99a1,9982,9983,9984,9985,9986", '"99a1" isn\'t a team number.'],
    [",9981,9982,9983,9984,9985,9986", "The match number is needed."],
  ])("%s", (line, message) => {
    expect(read(`Match,Red,Blue\n\n${line}`).problems).toEqual([{ line: 3, message }]);
  });
  test("the same match twice, however it is written", () => {
    expect(read("Q1,9981,9982,9983,9984,9985,9986\nMatch 1,9981,9982,9983,9984,9985,9986").problems)
      .toEqual([{ line: 2, message: "Match 1 is already on line 1. Each match needs its own number." }]);
  });
  test("limits size and the number of problems", () => {
    const lines = (n: number, team = 9981) => Array.from({ length: n }, (_, i) => `${i + 1},${team},9982,9983,9984,9985,9986`).join("\n");
    expect(read(lines(300))).toMatchObject({ problems: [], matches: { length: 300 } });
    expect(read(lines(301)).problems).toEqual([{ line: null, message: "There are 301 matches. The most you can save is 300." }]);
    expect(read("1".repeat(MAX_IMPORT_CHARS + 1)).problems).toHaveLength(1);
    expect(read(" \n ,, \n").problems).toHaveLength(1);
    expect(read("").problems).toHaveLength(1);
    expect(read(lines(300, 9999))).toMatchObject({ problems: { length: 50 }, more: 250 });
  });
});

test.each(["R1", "R1M1", "Blue 1", "Team-A"])("a first match called %s isn't mistaken for a heading", (label) => {
  const accepted = new Set([9980, 9981, 9982, 9983, 9984, 9985]);
  const found = readMatches(`${label}, 9980, 9981, 9982, 9983, 9984, 9985\n2, 9985, 9984, 9983, 9982, 9981, 9980`, accepted);
  // Saved, or reported with its line number. Never dropped in silence.
  expect(found.matches.length === 2 || found.problems.some((p) => p.line === 1)).toBe(true);
  for (const heading of ["Match,Red 1,Red 2,Red 3,Blue 1,Blue 2,Blue 3", "match r1 r2 r3 b1 b2 b3", "Match Red 1 Red 2 Red 3 Blue 1 Blue 2 Blue 3"]) {
    expect(readMatches(`${heading}\n1, 9980, 9981, 9982, 9983, 9984, 9985`, accepted)).toMatchObject({ problems: [], matches: [{ label: "1" }] });
  }
});
