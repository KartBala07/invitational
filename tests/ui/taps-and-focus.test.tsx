import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { installFocusKeeper } from "../../src/features/invitational/shared/focusKeeper";
import { installTapGuard } from "../../src/features/invitational/shared/tapGuard";
import { useAct } from "../../src/features/invitational/shared/useAct";

let stop: () => void;
beforeEach(() => { const a = installTapGuard(), b = installFocusKeeper(); stop = () => { a(); b(); }; });
afterEach(() => { stop(); cleanup(); vi.restoreAllMocks(); });

const done: string[] = [];
/** A list where the finished row goes away and the next one moves up under the finger. */
function List({ save = () => Promise.resolve() }: { save?: () => Promise<void> }) {
  const [rows, setRows] = useState(["A", "B", "C"]);
  return <section><h2>Rows</h2>{rows.map((r) => <Line key={r} name={r} save={save} gone={() => setRows((now) => now.filter((x) => x !== r))} />)}</section>;
}
function Line({ name, save, gone }: { name: string; save: () => Promise<void>; gone: () => void }) {
  const { act: run, busy } = useAct();
  return <button disabled={busy} onClick={() => void run(async () => { await save(); done.push(name); gone(); })}>{name}</button>;
}
let now = 1000;
beforeEach(() => { done.length = 0; now = 1000; vi.spyOn(performance, "now").mockImplementation(() => now); });
const tap = async (name: string, spot = { clientX: 100, clientY: 200 }) => { await act(async () => { fireEvent.click(screen.getByRole("button", { name }), { detail: 1, ...spot }); await Promise.resolve(); }); };
const frame = () => act(async () => { await new Promise((r) => setTimeout(r, 40)); });

test("a double tap acts once, even when the next row moves up under it", async () => {
  render(<List />);
  await tap("A");
  now += 250;
  await tap("B");
  expect(done).toEqual(["A"]);
  now += 1000;
  await tap("B");
  expect(done).toEqual(["A", "B"]);
});

test("a second tap right after a slow save ends is ignored too", async () => {
  let finish = () => {};
  render(<List save={() => new Promise((r) => { finish = r; })} />);
  await tap("A");
  now += 2000;
  await act(async () => { finish(); await Promise.resolve(); });
  now += 100;
  await tap("B");
  expect(done).toEqual(["A"]);
});

test("quick taps on different rows all count, and so does the keyboard", async () => {
  render(<List />);
  await tap("A");
  now += 200;
  await tap("B", { clientX: 100, clientY: 300 });
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "C" }), { detail: 0 }); await Promise.resolve(); });
  expect(done).toEqual(["A", "B", "C"]);
});

test("holding Enter down doesn't press again and again", () => {
  render(<List />);
  const button = screen.getByRole("button", { name: "A" });
  expect(fireEvent.keyDown(button, { key: "Enter" })).toBe(true);
  expect(fireEvent.keyDown(button, { key: "Enter", repeat: true })).toBe(false);
});

test("when the focused button goes away, focus moves to its section, not the top of the page", async () => {
  render(<List />);
  screen.getByRole("button", { name: "A" }).focus();
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "A" }), { detail: 0 }); await Promise.resolve(); });
  await frame();
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Rows" }));
});
