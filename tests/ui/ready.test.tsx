import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName, type FunctionReference } from "convex/server";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { ReadyTeams } from "../../src/features/invitational/queue/ReadyTeams";

const server = vi.hoisted(() => ({ ready: {}, send: vi.fn<(name: string, args: unknown) => Promise<unknown>>() }));
vi.mock("convex/react", () => ({
  useQuery: () => server.ready,
  useMutation: (ref: FunctionReference<"mutation">) => (args: unknown) => server.send(getFunctionName(ref), args),
}));
const NOW = Math.floor(Date.now() / 60_000) * 60_000;
const team = (number: number, played: number, waited: number | null, more: object = {}) => ({
  number, name: `Team ${number}`, isHere: true, played, readyAt: waited === null ? null : NOW - waited * 60_000, busy: null, ...more,
});
beforeEach(() => {
  server.send.mockReset().mockResolvedValue(null);
  server.ready = {
    teams: [team(9989, 0, 4), team(9982, 2, 18), team(9984, 2, 3, { busy: { where: "onField", label: "5" } }), team(9981, 1, null), team(9990, 0, null, { isHere: false })],
    suggested: [9989, 9982], nextLabel: "8",
  };
});
afterEach(cleanup);
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const place = (name: string) => screen.getByLabelText<HTMLSelectElement>(name);

test("shows whose turn it is, how long each has waited, and marks teams in one tap", async () => {
  render(<ReadyTeams />);
  expect(screen.getAllByRole("listitem").map((li) => li.textContent.replace("Take off", ""))).toEqual([
    "9989 Team 9989Hasn't played, waiting 4 min", "9982 Team 9982Played 2, waiting 18 min", "9984 Team 9984Played 2, on the field in Match 5",
  ]);
  await userEvent.click(button("Mark teams ready"));
  // Only teams that are here.
  expect(within(screen.getByRole("list", { name: "Teams that are here" })).getAllByRole("button").map((b) => b.textContent)).toEqual(["9981Played 1"]);
  await userEvent.click(button("Ready: team 9981"));
  await userEvent.click(button("Take team 9982 off the ready list"));
  expect(server.send.mock.calls).toEqual([["invReady:setReady", { teamNumber: 9981, ready: true }], ["invReady:setReady", { teamNumber: 9982, ready: false }]]);
});

test("the next match starts from the suggestion, teams swap places, and only the button saves it", async () => {
  server.send.mockResolvedValue({ status: "saved", label: "8" });
  render(<ReadyTeams />);
  await userEvent.click(button("Make the next match"));
  expect([place("Red 1").value, place("Red 2").value, place("Red 3").value]).toEqual(["9989", "9982", ""]);
  expect([...place("Red 3").options].map((o) => o.textContent)).toEqual(["Empty", "9989, hasn't played", "9982, played 2"]);
  await userEvent.selectOptions(place("Red 1"), "9982");
  expect([place("Red 1").value, place("Red 2").value]).toEqual(["9982", "9989"]);
  await userEvent.selectOptions(place("Blue 3"), "9989"); // moves, leaving Red 2 empty
  expect([place("Red 2").value, place("Blue 3").value]).toEqual(["", "9989"]);
  expect(server.send).not.toHaveBeenCalled();
  await userEvent.click(button("Add match 8"));
  expect(server.send).toHaveBeenCalledExactlyOnceWith("invReady:makeMatch", { teams: [9982, null, null, null, null, 9989] });
  expect(screen.getByRole("status").textContent).toBe("Match 8 is added: 9982, 9989.");
});

test("when someone else was first, it says what changed and empties those places", async () => {
  server.send.mockResolvedValue({ status: "changed", message: "Nothing was saved. Team 9989 is already in Match 8.", gone: [9989] });
  render(<ReadyTeams />);
  await userEvent.click(button("Make the next match"));
  await userEvent.click(button("Add match 8"));
  expect(screen.getByRole("alert").textContent).toContain("Team 9989 is already in Match 8.");
  expect([place("Red 1").value, place("Red 2").value]).toEqual(["", "9982"]);
  await userEvent.click(button("Suggest again"));
  expect(place("Red 1").value).toBe("9989");
});
