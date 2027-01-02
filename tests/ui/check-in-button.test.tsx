import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, test, vi } from "vitest";
import { CheckInButton } from "../../src/features/invitational/teams/CheckInButton";

afterEach(cleanup);
type Send = (pit: { pit?: string; evenIfPitTaken?: boolean }) => Promise<{ pitTaken: { pit: string; by: number[] } } | null>;
const show = (send: Send, pit: string | null = null, onDone = vi.fn()) => { render(<CheckInButton number={9981} pit={pit} send={send} onDone={onDone}>Check in</CheckInButton>); return onDone; };
const tap = (name: string) => userEvent.click(screen.getByRole("button", { name }));

test("one tap checks in, and the pit box can stay as it is", async () => {
  const send = vi.fn<Send>().mockResolvedValue(null);
  const onDone = show(send, "C1");
  expect(screen.getByLabelText<HTMLInputElement>("Pit for team 9981 (optional)").value).toBe("C1");
  await tap("Check in");
  expect(send).toHaveBeenCalledExactlyOnceWith({});
  expect(onDone).toHaveBeenCalledOnce();
});
test("a taken pit asks first, and only a clear yes goes ahead", async () => {
  const send = vi.fn<Send>().mockResolvedValueOnce({ pitTaken: { pit: "A1", by: [9982] } }).mockResolvedValue(null);
  const onDone = show(send);
  await userEvent.type(screen.getByLabelText("Pit for team 9981 (optional)"), "A1");
  await tap("Check in");
  expect(screen.getByText(/Team 9982 has it/)).toBeTruthy();
  expect(onDone).not.toHaveBeenCalled();
  await tap("Use it anyway");
  expect(send.mock.calls).toEqual([[{ pit: "A1" }], [{ pit: "A1", evenIfPitTaken: true }]]);
  expect(onDone).toHaveBeenCalledOnce();
});
