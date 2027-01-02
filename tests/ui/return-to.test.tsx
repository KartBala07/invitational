import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName, type FunctionReference } from "convex/server";
import { createMemoryRouter, RouterProvider } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { returnTo } from "@/features/invitational/accounts/returnTo";
import SignInPage from "@/features/invitational/accounts/SignInPage";
import AccountPage from "@/features/invitational/accounts/AccountPage";
import { RequireRole, StaffLayout } from "@/features/invitational/StaffLayout";

const server = vi.hoisted((): { me: unknown } => ({ me: null }));
vi.mock("convex/react", () => ({
  useQuery: (ref: FunctionReference<"query">) => (getFunctionName(ref) === "invAccounts:me" ? server.me : { open: false, ready: true }),
  useMutation: () => () => Promise.resolve(null),
  useConvexConnectionState: () => ({ isWebSocketConnected: true, hasInflightRequests: false, timeOfOldestInflightRequest: null }),
}));
vi.mock("@convex-dev/auth/react", () => ({ useAuthActions: () => ({ signOut: () => { server.me = null; return Promise.resolve(); }, setSession: () => Promise.resolve() }) }));

const person = (role: string) => ({ id: "u1", name: "Pat", role, signsInWith: "email" });
beforeEach(() => { server.me = null; });
afterEach(cleanup);

function open(path: string) {
  const router = createMemoryRouter([
    { path: "/signin", element: <SignInPage /> },
    { path: "/app", element: <StaffLayout />, children: [
      { index: true, element: <p>Home</p> }, { path: "teams/:number", element: <p>A team</p> }, { path: "account", element: <AccountPage /> },
      { path: "tvs", element: <RequireRole role="organizer"><p>TV list</p></RequireRole> },
    ] },
  ], { initialEntries: [path] });
  const ui = () => <RouterProvider router={router} />;
  const { rerender } = render(ui());
  const at = () => router.state.location.pathname + router.state.location.search;
  /** What the pages see once the server knows the person. */
  const signedIn = async (role: string) => { server.me = person(role); rerender(ui()); await router.navigate(router.state.location, { replace: true, state: router.state.location.state as unknown }); };
  return { at, signedIn };
}

test.each(["/app/tvs", "/app/teams/9981?from=home"])("%s is still the page after signing in", async (path) => {
  const { at, signedIn } = open(path);
  expect(await screen.findByRole("button", { name: "Sign in" })).toBeTruthy();
  expect(at()).toBe("/signin");
  await signedIn("owner");
  await vi.waitFor(() => { expect(at()).toBe(path); });
});

test("a volunteer sent back to an organizer page is told it isn't for them", async () => {
  const { at, signedIn } = open("/app/tvs");
  await signedIn("queuer");
  expect(await screen.findByText("Not for your account")).toBeTruthy();
  expect(at()).toBe("/app/tvs");
});

test.each(["Menu", "Your account"])("signing out on purpose from %s goes to sign-in, and the next person starts on Home", async (where) => {
  server.me = person("owner");
  const { at, signedIn } = open(where === "Menu" ? "/app/teams/9981" : "/app/account");
  if (where === "Menu") await userEvent.click(screen.getByRole("button", { name: "Menu" }));
  await userEvent.click(await screen.findByRole("button", { name: "Sign out" }));
  await vi.waitFor(() => { expect(at()).toBe("/signin"); });
  await signedIn("owner");
  await vi.waitFor(() => { expect(at()).toBe("/app"); });
});

test("only a path inside /app is followed", () => {
  for (const good of ["/app", "/app/tvs", "/app/teams/9981?a=1&b=/x"]) expect(returnTo(good)).toBe(good);
  for (const bad of [
    undefined, null, 5, "", "app/tvs", "/", "/signin", "/application", "/app/../signin", "/app/%2e%2e/setup", "//evil.example/app/tvs", "/\\evil.example/app",
    "https://evil.example/app/tvs", "javascript:alert(1)", "/app\\..\\..\\signin", "/\t/evil.example/app",
  ]) expect(returnTo(bad)).toBe("/app");
});
