import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName, type FunctionReference } from "convex/server";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import QueuePage from "../../src/features/invitational/queue/QueuePage";

type Any = FunctionReference<"query" | "mutation">;
type Server = { queries: Record<string, unknown>; calls: [string, unknown][]; reply: unknown; connection: object };
const server = vi.hoisted((): Server => ({ queries: {}, calls: [], reply: null, connection: {} }));
vi.mock("convex/react", () => ({
  useQuery: (ref: Any) => server.queries[getFunctionName(ref)],
  useConvexConnectionState: () => server.connection,
  useMutation: (ref: Any) => {
    const run = (args: unknown) => { server.calls.push([getFunctionName(ref), args]); return Promise.resolve(server.reply); };
    return Object.assign(run, { withOptimisticUpdate: () => run });
  },
}));

const match = (order: number, here: number[] = []) => ({
  order, label: String(order), red: [9981, 9982, 9983].map((n) => ({ n, name: `Team ${n}`, here: here.includes(n) })),
  blue: [9984, 9985, 9986].map((n) => ({ n, name: `Team ${n}`, here: here.includes(n) })),
});
const show = (version: number, queuing = 25, here = [9981, 9982, 9983, 9984]) => {
  server.queries["invQueue:state"] = {
    version, finished: false, hasMatches: true, canUndo: true, onField: match(queuing - 1), queuing: match(queuing, here), next: [match(queuing + 1)],
  };
  return <MemoryRouter><QueuePage /></MemoryRouter>;
};
const button = (name: string | RegExp) => screen.getByRole("button", { name });

const online = { hasEverConnected: true, isWebSocketConnected: true, hasInflightRequests: false, timeOfOldestInflightRequest: null };
beforeEach(() => { server.connection = online; server.calls = []; server.reply = { moved: true, message: null, version: 8 }; });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test("says who is missing in words, and calls anyway", async () => {
  render(show(7));
  expect(screen.getByRole("status").textContent).toContain("Not here yet: 9985, 9986.");
  expect(button("Here: team 9981").getAttribute("aria-pressed")).toBe("true");
  expect(button("Here: team 9985").getAttribute("aria-pressed")).toBe("false");
  await userEvent.click(button("Call next match"));
  expect(server.calls).toEqual([["invQueue:callNext", { version: 7 }]]);
  expect(screen.getByRole("status").textContent).toContain("Match 25 went to the field without 9985, 9986.");
});

test("explains a tap that came second", async () => {
  server.reply = { moved: false, message: "Someone else already called Match 26.", version: 8 };
  const { rerender } = render(show(7));
  await userEvent.click(button("Call next match"));
  rerender(show(8, 26));
  expect(screen.getByRole("status").textContent).toBe("Someone else already called Match 26.");
});

test("a tap meant for the screen a moment ago does nothing", async () => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(10_000);
  const { rerender } = render(show(7));
  rerender(show(8, 26));
  await userEvent.click(button("Call next match"));
  await userEvent.click(button("Here: team 9985"));
  await userEvent.click(button("Undo"));
  expect(server.calls).toEqual([]);
  expect(screen.getByRole("status").textContent).toContain("The queue just moved.");
  clock.mockReturnValue(11_000);
  await userEvent.click(button("Here: team 9985"));
  expect(server.calls).toEqual([["invQueue:setHere", { matchOrder: 26, team: 9985, here: true }]]);
});

test("skip and jump ask first, and send the version seen when asking", async () => {
  server.queries["invQueue:choices"] = [24, 25, 26, 27].map((order) => ({ order, label: String(order), skipped: order === 27 }));
  const { rerender } = render(show(7));
  await userEvent.click(button("Skip this match"));
  expect(server.calls).toEqual([]);
  rerender(show(8, 26));
  await userEvent.click(button("Skip Match 25"));
  expect(server.calls).toEqual([["invQueue:skip", { version: 7 }]]);

  cleanup();
  server.calls = [];
  render(show(7));
  await userEvent.click(button("Jump to a match"));
  const names = screen.getAllByRole("option").map((o) => o.textContent);
  expect(names).toEqual(["Choose a match", "Match 26", "Match 27 (skipped)"]);
  await userEvent.selectOptions(screen.getByLabelText("Match to queue now"), "27");
  await userEvent.click(button("Jump"));
  expect(server.calls).toEqual([]);
  await userEvent.click(button("Jump to Match 27"));
  expect(server.calls).toEqual([["invQueue:jump", { version: 7, to: 27 }]]);
});

test("a save that gets no answer for 3 seconds says so, and so does a lost connection", () => {
  vi.useFakeTimers();
  try {
    const { rerender } = render(show(7));
    const status = () => screen.getByRole("status").textContent;
    server.connection = { ...online, hasInflightRequests: true, timeOfOldestInflightRequest: new Date() };
    rerender(show(7));
    act(() => { vi.advanceTimersByTime(2900); });
    expect(status()).not.toContain("Not saved yet");
    act(() => { vi.advanceTimersByTime(200); });
    expect(status()).toContain("Not saved yet");
    server.connection = { ...server.connection, isWebSocketConnected: false };
    rerender(show(7));
    act(() => { vi.advanceTimersByTime(3100); });
    expect(status()).toMatch(/^No connection. Not saved yet/);
    server.connection = online;
    rerender(show(7));
    expect(status()).toContain("Not here yet");
  } finally { vi.useRealTimers(); }
});

test("opened without a connection, it says so instead of only loading", () => {
  vi.useFakeTimers();
  try {
    delete server.queries["invQueue:state"];
    server.connection = { ...online, hasEverConnected: false, isWebSocketConnected: false };
    render(<MemoryRouter initialEntries={["/app/queue"]}><QueuePage /></MemoryRouter>);
    act(() => { vi.advanceTimersByTime(3100); });
    expect(screen.getByRole("status").textContent).toContain("No connection");
  } finally { vi.useRealTimers(); }
});

test("waiting for data on a link that looks open but is dead says what to check", () => {
  vi.useFakeTimers();
  try {
    delete server.queries["invQueue:state"];
    render(<MemoryRouter initialEntries={["/app/queue"]}><QueuePage /></MemoryRouter>);
    expect(screen.getByRole("status").textContent).toBe("Loading…");
    act(() => { vi.advanceTimersByTime(4100); });
    expect(screen.getByRole("status").textContent).toContain("Check this phone's connection");
  } finally { vi.useRealTimers(); }
});
