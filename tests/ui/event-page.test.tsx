import { cleanup, render, screen } from "@testing-library/react";
import { getFunctionName, type FunctionReference } from "convex/server";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import EventPage from "../../src/features/invitational/public/EventPage";

const server = vi.hoisted(() => { const queries: Record<string, unknown> = {}; return { queries }; });
vi.mock("convex/react", () => ({ useQuery: (ref: FunctionReference<"query">) => server.queries[getFunctionName(ref)] }));
const at = (h: number) => Date.UTC(2027, 1, 6, h);
const today = {
  beforeYouCome: "Bring <b>glasses</b>\nNo <script>alert(1)</script>", isEventDay: true, sentence: "5 minutes behind",
  schedule: [{ title: "Lunch", start: at(12), end: at(13), state: "done" }, { title: "Practice matches", start: at(13), end: at(15), state: "running" }],
  onField: { label: "Match 5", red: [9984, null, 9985], blue: [null, null, null] }, queuing: { label: "Match 6", red: [null, null, null], blue: [9987, null, null] },
};
beforeEach(() => {
  server.queries = {
    "invEvent:publicInfo": { name: "Citrus Invitational", venue: "Orchard Hall", date: "2027-02-06", timeZone: "UTC", registrationOpen: true, mostPeople: null },
    "invAnnouncements:publicList": [], "invVisitors:day": today,
  };
});
afterEach(cleanup);
const open = () => render(<MemoryRouter><EventPage /></MemoryRouter>);
const headings = () => screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent);

test("the day: matches by number, the schedule, how late it is, and the rules as plain text", () => {
  const { container } = open();
  expect(headings()).toEqual(["Matches right now", "Today's schedule", "Before you come"]);
  const rows = screen.getAllByRole("listitem").map((li) => li.textContent);
  expect(rows).toEqual(["On the fieldMatch 5Red 9984, 9985", "QueuingMatch 6Blue 9987", "12:00 PM to 1:00 PMLunch · Done", "1:00 PM to 3:00 PMPractice matches · Now"]);
  expect(screen.getByText("Running 5 minutes behind")).toBeTruthy();
  expect(screen.getByText(/<script>alert\(1\)<\/script>/)).toBeTruthy();
  expect(container.querySelector("b, script")).toBeNull();
});
test("an event with none of it looks as it did before", () => {
  server.queries["invVisitors:day"] = { beforeYouCome: null, isEventDay: false, sentence: null, schedule: [], onField: null, queuing: null };
  open();
  expect(screen.queryAllByRole("heading", { level: 2 })).toEqual([]);
  expect(screen.getByText("Orchard Hall")).toBeTruthy();
});
