import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getFunctionName, type FunctionReference } from "convex/server";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import JoinPage from "@/features/invitational/accounts/JoinPage";
import SettingsPage from "@/features/invitational/accounts/SettingsPage";
import SetupPage from "@/features/invitational/accounts/SetupPage";
import SignInPage from "@/features/invitational/accounts/SignInPage";
import StaffPage from "@/features/invitational/accounts/StaffPage";

type Server = {
  queries: Record<string, unknown>;
  mutations: Record<string, (args: unknown) => Promise<unknown>>;
  setSession: (tokens: unknown) => Promise<void>;
};
const server = vi.hoisted((): Server => ({ queries: {}, mutations: {}, setSession: () => Promise.resolve() }));
type AnyRef = FunctionReference<"query" | "mutation">;
vi.mock("convex/react", () => ({
  useQuery: (ref: AnyRef) => server.queries[getFunctionName(ref)],
  useMutation: (ref: AnyRef) => (args: unknown) => server.mutations[getFunctionName(ref)]!(args),
}));
vi.mock("@convex-dev/auth/react", () => ({
  useAuthActions: () => ({ setSession: (t: unknown) => server.setSession(t), signOut: () => Promise.resolve() }),
}));

const me = { id: "u1", name: "Pat", role: "owner", signsInWith: "email" };
const tokens = { accessToken: "a", refreshToken: "r", refreshTokenExpiresAt: 1, userId: "u1" };
const settings = {
  name: "Citrus", venue: "Hall", date: "2027-02-01", timeZone: "America/Los_Angeles", teamCap: 36, arrivalInfo: "Go in",
  registrationOpen: true, isDemo: false, acceptedTeams: 3,
};
beforeEach(() => {
  server.queries = { "invAccounts:me": null, "invAccounts:setupState": { open: false, ready: false } };
  server.mutations = {};
  server.setSession = () => Promise.resolve();
});
afterEach(cleanup);

function page(path: string) {
  const ui = () => (
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/signin" element={<SignInPage />} /><Route path="/setup" element={<SetupPage />} /><Route path="/join" element={<JoinPage />} />
        <Route path="/settings" element={<SettingsPage />} /><Route path="/staff" element={<StaffPage />} /><Route path="/app" element={<p>Inside</p>} />
      </Routes>
    </MemoryRouter>
  );
  const { rerender } = render(ui());
  return { update: () => rerender(ui()) };
}

test("sign-in waits for the server to know the person before leaving the page", async () => {
  const signIn = vi.fn(() => Promise.resolve({ status: "complete", tokens }));
  server.mutations["invAccounts:signIn"] = signIn;
  const session = vi.fn(() => Promise.resolve());
  server.setSession = session;
  const { update } = page("/signin");
  await userEvent.type(screen.getByLabelText("Email"), "pat@example.com");
  await userEvent.type(screen.getByLabelText("Password"), "nine green crates");
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect(signIn).toHaveBeenCalledExactlyOnceWith({ email: "pat@example.com", password: "nine green crates" });
  expect(session).toHaveBeenCalledWith(tokens);
  expect(await screen.findByText("Signing you in")).toBeTruthy();
  expect(screen.queryByText("Inside")).toBeNull();
  server.queries["invAccounts:me"] = me;
  update();
  expect(await screen.findByText("Inside")).toBeTruthy();
});

test("a failed sign-in shows the message and keeps the email", async () => {
  server.mutations["invAccounts:signIn"] = () => Promise.resolve({ status: "error", message: "No match." });
  page("/signin");
  const email = screen.getByLabelText<HTMLInputElement>("Email");
  await userEvent.type(email, "pat@example.com");
  await userEvent.type(screen.getByLabelText("Password"), "wrong");
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect((await screen.findByRole("alert")).textContent).toBe("No match.");
  expect(email.value).toBe("pat@example.com");
});

test("sign-in takes an event code, helps password managers, and links to setup only while it's open", async () => {
  const withCode = vi.fn(() => Promise.resolve({ status: "error", message: "No." }));
  server.mutations["invAccounts:signInWithCode"] = withCode;
  const { update } = page("/signin");
  expect([screen.getByLabelText("Email"), screen.getByLabelText("Password")].map((x) => x.getAttribute("autocomplete"))).toEqual(["username", "current-password"]);
  expect(screen.queryByRole("link", { name: /Set up/ })).toBeNull();
  server.queries["invAccounts:setupState"] = { open: true, ready: true, missing: [] };
  update();
  expect(screen.getByRole("link", { name: /Set up/ }).getAttribute("href")).toBe("/setup");
  await userEvent.click(screen.getByRole("button", { name: "Use an event code" }));
  const code = screen.getByLabelText("Event code");
  expect(code.getAttribute("autocomplete")).toBe("one-time-code");
  await userEvent.type(code, "abcd-efgh-jkmn");
  await userEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect(withCode).toHaveBeenCalledWith({ code: "abcd-efgh-jkmn" });
});

test("setup names what is missing, and closes", () => {
  server.queries["invAccounts:setupState"] = { open: true, ready: false, missing: ["DATA_KEY"] };
  const { update } = page("/setup");
  expect(screen.getByText("DATA_KEY")).toBeTruthy();
  expect(screen.queryByText("SETUP_CODE")).toBeNull();
  server.queries["invAccounts:setupState"] = { open: false, ready: false };
  update();
  expect(screen.getByText("Setup is finished")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

test("joining takes the token out of the address and sends it once", async () => {
  window.history.replaceState(null, "", "/join#secret-token");
  server.queries["invAccounts:inviteInfo"] = { name: "Sam", role: "queuer" };
  const accept = vi.fn(() => Promise.resolve({ status: "complete", tokens }));
  server.mutations["invAccounts:acceptInvite"] = accept;
  const { update } = page("/join");
  expect(window.location.href).not.toContain("secret-token");
  expect(screen.getByLabelText("Password").getAttribute("autocomplete")).toBe("new-password");
  await userEvent.type(screen.getByLabelText("Email"), "sam@example.com");
  await userEvent.type(screen.getByLabelText("Password"), "nine green crates");
  await userEvent.click(screen.getByRole("button", { name: "Join" }));
  expect(accept).toHaveBeenCalledWith({ token: "secret-token", name: "Sam", email: "sam@example.com", password: "nine green crates" });
  // Using the invite ends it. That must not flash "This invite doesn't work".
  server.queries["invAccounts:inviteInfo"] = null;
  update();
  expect(screen.getByText("Signing you in")).toBeTruthy();
});

test("settings sends only what changed, and asks before moving the date", async () => {
  const save = vi.fn(() => Promise.resolve(null));
  server.mutations["invEvent:updateSettings"] = save;
  server.queries["invAccounts:me"] = { ...me, role: "organizer" };
  server.queries["invEvent:settings"] = settings;
  const { update } = page("/settings");
  const venue = screen.getByLabelText<HTMLInputElement>("Venue");
  await userEvent.clear(venue);
  await userEvent.type(venue, "Barn");
  server.queries["invEvent:settings"] = { ...settings, name: "Renamed by someone else" };
  update();
  await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
  expect(save).toHaveBeenLastCalledWith({ venue: "Barn" });
  await screen.findByText("Saved.");
  const date = screen.getByLabelText("Date");
  await userEvent.clear(date);
  await userEvent.type(date, "2027-03-05");
  await userEvent.click(screen.getByRole("button", { name: "Save settings" }));
  expect(save).toHaveBeenCalledTimes(1);
  await userEvent.click(await screen.findByRole("button", { name: "Move the event" }));
  await waitFor(() => expect(save).toHaveBeenLastCalledWith({ date: "2027-03-05" }));
});

test("an invite link is shown once with a copy button, and only owners can invite organizers", async () => {
  server.queries["invAccounts:me"] = me;
  server.queries["invStaff:list"] = [{ ...me, active: true }];
  server.queries["invStaff:pendingInvites"] = [];
  server.queries["invEvent:publicInfo"] = settings;
  server.mutations["invStaff:invite"] = () => Promise.resolve({ token: "tok", expiresAt: 1 });
  const { update } = page("/staff");
  const user = userEvent.setup();
  await user.type(screen.getAllByLabelText("Name")[0]!, "Sam");
  await user.selectOptions(screen.getByLabelText("What they'll do"), "organizer");
  await user.click(screen.getByRole("button", { name: "Make invite link" }));
  const shown = await screen.findByLabelText<HTMLInputElement>("Invite link for Sam");
  expect(shown.value).toBe(`${window.location.origin}/join#tok`);
  expect(screen.getByText(/won't be shown again/)).toBeTruthy();
  await user.click(screen.getByRole("button", { name: "Copy" }));
  expect(await navigator.clipboard.readText()).toBe(shown.value);
  await user.click(screen.getByRole("button", { name: "Done" }));
  expect(screen.queryByLabelText("Invite link for Sam")).toBeNull();
  server.queries["invAccounts:me"] = { ...me, role: "organizer" };
  update();
  expect(screen.queryByLabelText("What they'll do")).toBeNull();
});
