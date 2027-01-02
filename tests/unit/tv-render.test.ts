// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { beforeEach, expect, test } from "vitest";
import type { Board } from "../../convex/invLib/board";
import type { View } from "../../tv/app";
import { createRenderer } from "../../tv/render";

const html = readFileSync("tv/tv.html", "utf8");
const EVIL = '<img src=x onerror="alert(1)">';
const teams = (from: number) => [0, 1, 2].map((i) => ({ n: from + i, name: `Test team ${from + i}` }));
const match = (label: string) => ({ label, red: teams(9991), blue: teams(9994) });
const board: Board = {
  build: "b", now: Date.UTC(2027, 1, 6, 21, 42), utcOffsetMin: -480, eventName: "Citrus Invitational", phase: "running",
  onField: match("24"), queuing: match("25"), next: [match("26")], delayMin: 18, announcement: null,
};
const view = (fields: Partial<Board> = {}, more: object = {}): View => ({ kind: "board", board: { ...board, ...fields }, now: 0, serverNow: board.now, staleSince: null, ...more });
let render: (view: View) => void;
const text = (id: string) => document.getElementById(id)!.textContent;
const visible = (id: string) => document.getElementById(id)!.style.display !== "none";

beforeEach(() => {
  document.documentElement.innerHTML = html.replace(/<script.*?<\/script>/g, "");
  render = createRenderer(document, "example.com");
});

test("a running match", () => {
  render(view());
  expect([text("field"), text("delay"), text("clock"), text("match")]).toEqual(["Match 24", "18 min behind", "1:42 PM", "Match 25"]);
  expect([text("red0n"), text("red0t"), text("blue2n")]).toEqual(["9991", "Test team 9991", "9996"]);
  expect(text("next-items")).toBe("Match 26Red9991 9992 9993Blue9994 9995 9996");
  expect([visible("stale"), visible("message"), visible("pairing"), visible("starting")]).toEqual([false, false, false, false]);
});
test("empty places stay blank, and an empty alliance leaves its space to the other", () => {
  const partial = { label: "25", red: [{ n: 9991, name: "A" }, { n: 9993, name: "C", place: 3 }], blue: [] };
  render(view({ queuing: partial, next: [partial, { label: "27", red: [], blue: teams(9994) }] }));
  expect([text("red0n"), text("red1n"), text("red1t"), text("red2n"), text("red2t")]).toEqual(["9991", "", "", "9993", "C"]);
  expect([visible("red-row"), visible("blue-row"), document.getElementById("queuing")!.className]).toEqual([true, false, "one"]);
  expect(text("next-items")).toBe("Match 25Red9991 9993Match 27Blue9994 9995 9996");
  render(view());
  expect([visible("red-row"), visible("blue-row"), document.getElementById("queuing")!.className]).toEqual([true, true, ""]);
});
test("old boards say so and keep the match", () => {
  render(view({}, { staleSince: board.now }));
  expect(text("stale")).toBe("Not updating since 1:42 PM");
  expect(visible("stale") && visible("queuing")).toBe(true);
});
test("an announcement shows along with the match, and goes away", () => {
  render(view({ announcement: "Lunch is late" }));
  expect(document.getElementById("board")!.className).toBe("has-alert");
  expect(text("alert-text")).toBe("Lunch is late");
  expect(visible("queuing")).toBe(true);
  render(view());
  expect(document.getElementById("board")!.className).toBe("");
});
test("waiting and finished", () => {
  render(view({ phase: "waiting", onField: null, queuing: null, next: [] }));
  expect(text("message-text")).toMatch(/hasn't started/);
  expect(visible("queuing")).toBe(false);
  render(view({ phase: "finished", onField: null, queuing: null }));
  expect(text("message-text")).toMatch(/All matches are done/);
});
test("text from the server never becomes HTML", () => {
  const bad = { label: EVIL, red: [{ n: 1, name: EVIL }], blue: [{ n: 2, name: EVIL }] };
  const images = document.querySelectorAll("img").length;
  render(view({ announcement: EVIL, eventName: EVIL, onField: bad, queuing: bad, next: [bad] }));
  expect(document.querySelectorAll("img").length).toBe(images);
  expect(text("red0t")).toBe(EVIL);
  expect(text("red1n")).toBe(""); // and a missing team leaves no old one behind
});
test("pairing", () => {
  render({ kind: "pairing", code: "ABC234", offline: false });
  expect([text("code"), text("host")]).toEqual(["ABC234", "example.com"]);
  render({ kind: "pairing", code: null, offline: true });
  expect(text("pair-note")).toMatch(/No connection/);
  expect(visible("code-help")).toBe(false);
});
