import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { lazy, Suspense } from "react";
import { Link, MemoryRouter, Route, Routes } from "react-router";
import { afterEach, expect, test, vi } from "vitest";
import { PageProblem } from "../../src/features/invitational/shared/PageProblem";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

test("a page whose file can't be fetched shows a way forward, and other pages still open", async () => {
  vi.spyOn(console, "error").mockImplementation(() => undefined); // React reports the error it caught
  const Gone = lazy(() => Promise.reject<{ default: () => null }>(new Error("404")));
  render(
    <MemoryRouter initialEntries={["/gone"]}>
      <Link to="/fine">Fine</Link>
      <PageProblem><Suspense fallback="Loading">
        <Routes><Route path="/gone" element={<Gone />} /><Route path="/fine" element={<p>All good</p>} /></Routes>
      </Suspense></PageProblem>
    </MemoryRouter>,
  );
  expect(await screen.findByText("Couldn't open this page")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Reload" })).toBeTruthy();
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("offline"));
  await userEvent.click(screen.getByRole("button", { name: "Reload" }));
  expect(screen.getByRole("alert").textContent).toContain("Still no connection");
  await userEvent.click(screen.getByRole("link", { name: "Fine" }));
  expect(screen.getByText("All good")).toBeTruthy();
});
