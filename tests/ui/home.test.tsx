import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName, type FunctionReference } from "convex/server";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import HomePage from "../../src/features/invitational/eventday/HomePage";

const server = vi.hoisted(() => {
  const queries: Record<string, unknown> = {};
  return { queries, send: vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>() };
});
type Ref = FunctionReference<"query" | "mutation">;
vi.mock("convex/react", () => ({
  useQuery: (ref: Ref) => server.queries[getFunctionName(ref)],
  useMutation: (ref: Ref) => (args: Record<string, unknown>) => server.send(getFunctionName(ref), args),
}));

const arrival = (n: number) => ({ id: `c${n}`, teamNumber: n, teamName: `Team name ${n}`, headcount: 12, submittedAt: 0, needs: "" });
const open = () => render(<MemoryRouter><HomePage /></MemoryRouter>);
beforeEach(() => {
  server.send.mockReset().mockResolvedValue(null);
  server.queries = {
    "invToday:get": { timeZone: "UTC", isEventDay: true, date: "2027-02-06", sentence: "On time", running: null, next: null, items: [{ key: "waiting", text: "7 teams wait", page: "teams", attention: true }] },
    "invSchedule:list": null,
    "invQueue:state": { queuing: null, onField: null, finished: false },
    "invCheckIn:waiting": [9980, 9981, 9982, 9983, 9984, 9985, 9986].map(arrival),
  };
});
afterEach(cleanup);

test("check-ins from the QR code can be confirmed right here, and the rest are one tap away", async () => {
  open();
  expect(screen.getByText("7 to confirm")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: /^Confirm team/ })).toHaveLength(5);
  expect(screen.getByRole("link", { name: "See all 7" }).getAttribute("href")).toBe("/app/teams");
  // Said once, not again in the list below.
  expect(screen.getByText("Nothing needs you right now.")).toBeTruthy();
  await userEvent.click(screen.getByRole("button", { name: "Confirm team 9981 is here" }));
  expect(server.send).toHaveBeenCalledExactlyOnceWith("invCheckIn:confirm", { checkInId: "c9981" });
  expect(screen.getByRole("status").textContent).toBe("Team 9981 is confirmed here.");
});
test("a failed confirm says so, and never claims the team is here", async () => {
  server.send.mockRejectedValue(new Error("offline"));
  open();
  await userEvent.click(screen.getByRole("button", { name: "Confirm team 9980 is here" }));
  expect(screen.getByRole("alert")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toBe("");
});
