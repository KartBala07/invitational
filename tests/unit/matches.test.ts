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
    ["1,,,,,,", "Match 1 has no teams. It needs at least one."],
    ["1,-,-,-,-,-,-", "Match 1 has no teams. It needs at least one."],
    ["1 9981 9982 9983 9984 9985", "Match 1 has 5 teams. Put a dash in each empty place, so the others keep theirs."],
    ["1; 9981 9982; 9984 9985 9986", "Match 1 has 5 teams. Put a dash in each empty place, so the others keep theirs."],
    ["1,9981,9982,,,9984,,9985", "Match 1 has more than six places. Use three red, then three blue, or add a heading row with names like Red 1 and Blue 3."],
    ["1,9981,9982,9983,9984,9985,9986,9987", "Match 1 has 7 teams. It can have six at most: three red, then three blue."],
    ["1,9981,-,9981,,,", "Team 9981 is in Match 1 twice."],
    ["1,9981,-,9999,,,", "Team 9999 isn't on the accepted list. Check the number, or accept the team first."],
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

describe("empty places", () => {
  const sides = (text: string) => {
    const { matches, problems } = read(text);
    expect(problems).toEqual([]);
    return matches.map((m) => [m.label, ...m.red, ...m.blue]);
  };
  const _ = null;
  test("keep every team in its own place", () => {
    const rows = ["1,9981,-,9982,,,", "2,9981,9982,9983,,,", "3,9981,-,-,-,-,-", "4,9980,9981,9982,9983,9984,9985"];
    const places = [["1", 9981, _, 9982, _, _, _], ["2", 9981, 9982, 9983, _, _, _], ["3", 9981, _, _, _, _, _], ["4", 9980, 9981, 9982, 9983, 9984, 9985]];
    for (const separator of [",", ";", "\t"]) expect(sides(rows.join("\n").replaceAll(",", separator))).toEqual(places);
  });
  test.each([
    ["1,,,9982,,9984,", ["1", _, _, 9982, _, 9984, _]],
    ["1,9981,9982", ["1", 9981, 9982, _, _, _, _]], // a spreadsheet can drop the empty cells at the end
    ["1,9981,–,—,−,--,9986", ["1", 9981, _, _, _, _, 9986]],
    ["1 9981 - 9982 - - -", ["1", 9981, _, 9982, _, _, _]],
    ["Match 1, 9981 - 9982, - - -", ["1", 9981, _, 9982, _, _, _]],
    ["1,9981,9982,9983,,9984,9985,9986", ["1", 9981, 9982, 9983, 9984, 9985, 9986]], // a blank column between the sides
    ["Red Final,9981,-,9982,,,", ["Red Final", 9981, _, 9982, _, _, _]],
    ["R1,9981,-,-,-,-,-", ["R1", 9981, _, _, _, _, _]],
  ])("%s", (text, places) => { expect(sides(text)).toEqual([places]); });
  test("a heading row says which column is which, and the rest are ignored", () => {
    expect(sides("Time,Match,Red Score,Blue 3,Red 1,Red 3,Blue Score\n2:30,1,45,9984,9981,9982,0\n2:40,2,,,-,9983,12\n,,7,,,,8")).toEqual([
      ["1", 9981, _, 9982, _, _, 9984], ["2", _, _, 9983, _, _, _],
    ]);
    expect(sides("Match Number\tRed 1\tRed 2\tRed 3\tBlue 1\tBlue 2\tBlue 3\n1\t\t\t9983\t\t\t")).toEqual([["1", _, _, 9983, _, _, _]]);
    expect(sides("\tMatch\tRed Alliance 1\n\t7\t9981")).toEqual([["7", 9981, _, _, _, _, _]]);
    expect(read("Match,Red 1,Red 1\n1,9981,9982").problems).toEqual([{ line: 1, message: "The heading has Red 1 twice. Name each column once." }]);
    expect(read("Match,Red 1,Red 2\n1,9981,x").problems).toEqual([{ line: 2, message: '"x" isn\'t a team number.' }]);
  });
  test("a match with no teams is reported, never dropped as a heading", () => {
    for (const text of ["Final,-,-,-,-,-,-", "R1,-,-,-,-,-,-"]) expect(read(text).problems).toMatchObject([{ line: 1, message: expect.stringContaining("no teams") as string }]);
  });
});
