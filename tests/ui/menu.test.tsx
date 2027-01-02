import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter, RouterProvider } from "react-router";
import { act } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { StaffLayout } from "@/features/invitational/StaffLayout";

vi.mock("convex/react", () => ({
  useQuery: () => ({ id: "u1", name: "Pat", role: "owner", signsInWith: "email" }),
  useConvexConnectionState: () => ({ isWebSocketConnected: true, hasInflightRequests: false, timeOfOldestInflightRequest: null }),
}));
vi.mock("@convex-dev/auth/react", () => ({ useAuthActions: () => ({ signOut: () => Promise.resolve() }) }));
afterEach(cleanup);

test("the menu closes on any tap in it, and stays closed after Back", async () => {
  const router = createMemoryRouter(
    [{ path: "/app", element: <StaffLayout />, children: [{ path: "today", element: <p>Today page</p> }, { path: "issues", element: <p>Issues page</p> }] }],
    { initialEntries: ["/app/today"] },
  );
  render(<RouterProvider router={router} />);
  const menu = () => screen.queryByRole("navigation", { name: "All pages" });
  const tap = async (name: string) => {
    await userEvent.click(screen.getByRole("button", { name: "Menu" }));
    const link = [...menu()!.querySelectorAll("a")].find((a) => a.textContent === name)!;
    await userEvent.click(link);
  };
  await tap("Home"); // the page already open
  expect(menu()).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Menu" }));
  await userEvent.click(screen.getByText("Today page")); // beside the menu
  expect(menu()).toBeNull();
  await tap("Issues");
  expect(screen.getByText("Issues page")).toBeTruthy();
  expect(menu()).toBeNull();
  await act(() => router.navigate(-1));
  expect(screen.getByText("Today page")).toBeTruthy();
  expect(menu()).toBeNull();
});

test("picking a theme keeps the menu open, is remembered, and tells theme.js", async () => {
  const told = vi.fn();
  window.addEventListener("themechange", told);
  const router = createMemoryRouter([{ path: "/app", element: <StaffLayout />, children: [{ path: "today", element: <p>Home page</p> }] }], { initialEntries: ["/app/today"] });
  render(<RouterProvider router={router} />);
  await userEvent.click(screen.getByRole("button", { name: "Menu" }));
  expect(screen.getByRole("button", { name: "System" }).getAttribute("aria-pressed")).toBe("true");
  await userEvent.click(screen.getByRole("button", { name: "Dark" }));
  expect(screen.getByRole("button", { name: "Dark" }).getAttribute("aria-pressed")).toBe("true");
  expect(localStorage.getItem("theme")).toBe("dark");
  expect(told).toHaveBeenCalledOnce();
  localStorage.clear();
});
