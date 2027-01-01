import { describe, expect, test } from "vitest";
import { fixesPrompt, readRanking, withoutContacts } from "../../convex/invLib/ai";

const fixes = [{ title: "Lunch", fromMin: 30, toMin: 20, savesMin: 10 }, { title: "Awards", fromMin: 12, toMin: 6, savesMin: 6 }];
const reply = (...order: unknown[]) => JSON.stringify({ order });

describe("nothing that looks like a contact is sent", () => {
  test.each([
    "pat@example.com", "pat.o'neil+x@mail.example.org", "555-0142", "(530) 555-0142", "+1 530 555 0142", "530.555.0142", "5305550142", "530–555–0142",
  ])("%s", (contact) => {
    expect(withoutContacts(`Call Lunch desk ${contact} now`)).toBe("Call Lunch desk [removed] now");
  });
  test.each(["The day is 2027-02-06.", "Matches 13 to 24", "Teams 9981, 9982, 9983", "From 12 to 6 minutes", "8:40 AM to 9:00 AM"])("%s stays", (text) => {
    expect(withoutContacts(text)).toBe(text);
  });
});

describe("a ranking may only reorder the app's own fixes", () => {
  test("reorders them", () => {
    expect(readRanking(reply({ number: 2, why: "Small" }, { number: 1, why: "Big" }), fixes)).toEqual([{ fix: fixes[1], why: "Small" }, { fix: fixes[0], why: "Big" }]);
  });
  test.each([
    ["not JSON", "Sure! 1, 2"], ["null", "null"], ["one missing", reply({ number: 1, why: "" })],
    ["one twice", reply({ number: 1, why: "" }, { number: 1, why: "" })], ["one made up", reply({ number: 1, why: "" }, { number: 3, why: "" })],
    ["zero", reply({ number: 0, why: "" }, { number: 1, why: "" })], ["a fraction", reply({ number: 1.5, why: "" }, { number: 1, why: "" })],
    ["no reason", reply({ number: 1 }, { number: 2, why: "" })], ["an empty item", reply(null, { number: 2, why: "" })],
  ])("refuses %s", (_name, text) => { expect(readRanking(text, fixes)).toBeNull(); });
  test("the question lists each fix once", () => {
    expect(fixesPrompt("Facts.", fixes)).toContain('2. Shorten "Awards" from 12 to 6 minutes. Saves 6 minutes.');
  });
});
