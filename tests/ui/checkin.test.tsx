import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName, type FunctionReference } from "convex/server";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import CheckInPage from "../../src/features/invitational/public/CheckInPage";
import RegisterPage from "../../src/features/invitational/public/RegisterPage";
import CheckInCodePage from "../../src/features/invitational/teams/CheckInCodePage";

/** Stands in for the server: answers by function name, and records what was sent. */
const server = vi.hoisted(() => {
  const queries: Record<string, unknown> = {};
  return { queries, send: vi.fn<(name: string, args: Record<string, unknown>) => Promise<unknown>>() };
});
type Ref = FunctionReference<"query" | "mutation">;
vi.mock("convex/react", () => ({
  useQuery: (ref: Ref, args: unknown) => (args === "skip" ? undefined : server.queries[getFunctionName(ref)]),
  useMutation: (ref: Ref) => (args: Record<string, unknown>) => server.send(getFunctionName(ref), args),
}));

const TOKEN = "A".repeat(43);
const event = { name: "Citrus Invitational", venue: "Orchard Hall", date: "2027-02-06", timeZone: "America/Los_Angeles", registrationOpen: true };
let page = 0;
/** Each test gets its own path, because a token is remembered per path. */
const openLink = (hash: string) => { window.history.replaceState(null, "", `/c${++page}${hash}`); };
beforeEach(() => {
  server.send.mockReset();
  server.queries = {
    "invCheckIn:codeInfo": { valid: true, eventName: event.name }, "invEvent:publicInfo": event, "invCheckIn:codeStatus": null,
  };
});
afterEach(cleanup);

async function fillIn() {
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("Team number"), "9991");
  await user.type(screen.getByLabelText("How many people came?"), "24");
  await user.type(screen.getByLabelText("Name"), "Casey Example");
  await user.type(screen.getByLabelText("Mobile number"), "555-0142");
  return user;
}
const checkIn = () => screen.getByRole("button", { name: "Check in" });

test("check-in: keeps what was typed after an error, reuses the key for a repeat, and ends on where to go", async () => {
  openLink(`#${TOKEN}`);
  render(<CheckInPage />);
  expect(window.location.hash).toBe("");
  const user = await fillIn();
  server.send.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce({ status: "error", message: "Try again soon." }).mockResolvedValueOnce({ status: "done", arrivalInfo: "Go to the north door." });
  await user.click(checkIn());
  await screen.findByRole("alert");
  await user.click(checkIn());
  await screen.findByText("Try again soon.");
  expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe("Casey Example");
  await user.type(screen.getByLabelText("Need anything? (optional)"), "A ramp");
  await user.click(checkIn());
  await screen.findByText("Go to the north door.");
  const sent = server.send.mock.calls.map(([, args]) => args);
  expect(sent[2]).toMatchObject({ token: TOKEN, teamNumber: 9991, headcount: 24, contactName: "Casey Example", contactPhone: "555-0142", needs: "A ramp", website: "" });
  expect(sent[0]!.submitKey).toBe(sent[1]!.submitKey);
  expect(sent[2]!.submitKey).not.toBe(sent[1]!.submitKey);
  expect(sent[0]!.submitKey).toMatch(/^[0-9a-f]{32}$/);
});
test("check-in: phones get the right keyboards", () => {
  openLink(`#${TOKEN}`);
  render(<CheckInPage />);
  expect(screen.getByLabelText("Team number").getAttribute("inputmode")).toBe("numeric");
  expect(screen.getByLabelText("How many people came?").getAttribute("inputmode")).toBe("numeric");
  expect(screen.getByLabelText("Mobile number").getAttribute("type")).toBe("tel");
  expect(screen.getByLabelText("Mobile number").getAttribute("autocomplete")).toBe("tel");
});
test("check-in: a missing or dead code points to Event Admin", () => {
  openLink("");
  render(<CheckInPage />);
  expect(screen.getByText(/Event Admin/)).toBeTruthy();
  cleanup();
  server.queries["invCheckIn:codeInfo"] = { valid: false, eventName: event.name };
  openLink(`#${TOKEN}`);
  render(<CheckInPage />);
  expect(screen.getByText(/stopped working.*Event Admin/)).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});
test("poster: shown after making a code, with the address under it; replacing a live one asks first", async () => {
  const user = userEvent.setup();
  server.send.mockResolvedValue({ token: TOKEN, expiresAt: 2 });
  const view = render(<CheckInCodePage />);
  await user.click(screen.getByRole("button", { name: "Make a code" }));
  server.queries["invCheckIn:codeStatus"] = { createdAt: 1, expiresAt: 2 };
  view.rerender(<CheckInCodePage />);
  expect(screen.getByText(`${window.location.origin}/c#${TOKEN}`)).toBeTruthy();
  expect(screen.getByRole("img", { name: "Check-in QR code" }).querySelector("path")!.getAttribute("d")!.length).toBeGreaterThan(1000);
  await user.click(screen.getByRole("button", { name: "Make a new code" }));
  await screen.findByText("Replace the code?");
  expect(server.send).toHaveBeenCalledTimes(1);
  await user.click(screen.getByRole("button", { name: "Cancel" }));
  // Someone else turned it off: the dead poster goes away.
  server.queries["invCheckIn:codeStatus"] = null;
  view.rerender(<CheckInCodePage />);
  await waitFor(() => expect(screen.queryByLabelText("Poster")).toBeNull());
});
test("registration: closed shows no form", () => {
  server.queries["invEvent:publicInfo"] = { ...event, registrationOpen: false };
  render(<MemoryRouter><RegisterPage /></MemoryRouter>);
  expect(screen.getByText("Registration is closed")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});
