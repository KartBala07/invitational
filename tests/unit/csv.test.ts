import { describe, expect, test } from "vitest";
import { MAX_IMPORT_ROWS, neutralize, parseCsv, readTeamRows, restore, toCsv } from "../../convex/invLib/csv";

describe("cells a spreadsheet could run", () => {
  test.each(["=1+1", "+1 555-0142", "-5", "@SUM(A1)", "\tx", "\rx", "\n=x", "'=1", "''=1", "＝1+1"])("%j is neutralized and comes back exactly", (cell) => {
    expect(neutralize(cell)).toBe(`'${cell}`);
    expect(restore(neutralize(cell))).toBe(cell);
  });
  test.each(["", "Citrus", "9991", "'quoted'", "O'Neil", "a=b", "555-0142"])("%j is left alone", (cell) => {
    expect(neutralize(cell)).toBe(cell);
    expect(restore(cell)).toBe(cell);
  });
});

describe("writing", () => {
  test("marks UTF-8, quotes every cell and doubles quotes", () => {
    expect(toCsv([["a", 'say "hi"'], ["=1", "x,y\nz"]])).toBe('\ufeff"a","say ""hi"""\r\n"\'=1","x,y\nz"\r\n');
  });
  test("what is written reads back the same", () => {
    const rows = [["a,b", 'q"q', "two\nlines"], ["+1 555-0142", "é", "'=x"]];
    expect(parseCsv(toCsv(rows)).rows.map((r) => r.cells.map(restore))).toEqual(rows);
  });
});

describe("reading", () => {
  test.each(["a,b\n1,2", "a,b\r\n1,2\r\n", "\ufeffa,b\r1,2\r\r"])("line endings and the UTF-8 mark (%#)", (text) => {
    expect(parseCsv(text).rows.map((r) => r.cells)).toEqual([["a", "b"], ["1", "2"]]);
  });
  test("line numbers count lines inside quotes and blank lines", () => {
    expect(parseCsv('a\n"x\ny"\n\nb').rows.map((r) => r.line)).toEqual([1, 2, 5]);
  });
  test("an unclosed quote names its line", () => {
    expect(parseCsv('a\nb\n"oops\nmore').problem).toMatchObject({ line: 3 });
  });
});

describe("a teams file", () => {
  const read = (text: string) => readTeamRows(text, 500);
  test("columns in any order; blanks are left out; others are named as ignored", () => {
    const { rows, problems, ignored } = read("Name,Shoe size,NUMBER,Contact phone,Checked in,Fee received,Status\nLemon Bots,9,9991,'+1 555-0142,Yes,yes,accepted\n,,9992,,,,");
    expect(problems).toEqual([]);
    expect(rows[0]).toMatchObject({ line: 2, number: 9991, name: "Lemon Bots", contactPhone: "+1 555-0142", feeReceived: true, status: "accepted" });
    expect(Object.entries(rows[1]!).filter(([, v]) => v !== undefined)).toEqual([["line", 3], ["number", 9992]]);
    expect(ignored).toEqual(["Shoe size", "Checked in"]);
  });
  test("every problem is listed with its line", () => {
    const { problems } = read("Team number,Team name,Headcount,Status,Fee received\n9991,A,0,here,maybe\nabc,B\n9992,C\n9992,D\n9993,E,1,accepted,yes,extra");
    expect(problems.map((p) => p.line)).toEqual([2, 2, 2, 3, 5, 6]);
  });
  test.each([["", "empty"], ["Team name\nA", "Team number"], ["Team number", "no teams"], ["number,team number\n1,2", "two"]])("%j explains what's wrong", (text, words) => {
    const { rows, problems } = read(text);
    expect(rows).toEqual([]);
    expect(problems[0]!.message).toContain(words);
  });
  test("size limits: 500 teams and 200 kB, counted in bytes", () => {
    const many = (n: number) => `Team number\n${Array.from({ length: n }, (_, i) => i + 1).join("\n")}`;
    expect(read(many(MAX_IMPORT_ROWS)).rows).toHaveLength(MAX_IMPORT_ROWS);
    expect(read(many(MAX_IMPORT_ROWS + 1)).problems).toHaveLength(1);
    expect(read(`Team number,Notes\n1,${"é".repeat(100_001)}`).problems[0]!.message).toContain("200 kB");
  });
});
