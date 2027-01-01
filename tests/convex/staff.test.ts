import authTest from "@convex-dev/auth/test";
import { afterEach, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { MAX_PEOPLE } from "../../convex/invEvent";
import { HOUR } from "../../convex/invLib/time";
import { TEST_SETUP_CODE, setupWithEvent, staff, type T } from "./setup";

const PASSWORD = "nine green citrus crates";
afterEach(() => { vi.useRealTimers(); });

async function firstOwner(t: T) {
  const made = await t.mutation(api.invAccounts.createFirstOwner, { setupCode: TEST_SETUP_CODE, name: "Pat", email: "pat@example.com", password: PASSWORD });
  if (made.status !== "complete") throw new Error(made.message);
  return { id: made.tokens.userId as Id<"invUsers">, as: t.withIdentity(authTest.sessionIdentity(made.tokens)) };
}
type Someone = Awaited<ReturnType<typeof firstOwner>>;
async function join(t: T, token: string, email: string) {
  const made = await t.mutation(api.invAccounts.acceptInvite, { token, name: "Sam", email, password: PASSWORD });
  if (made.status !== "complete") throw new Error(made.message);
  return { id: made.tokens.userId as Id<"invUsers">, as: t.withIdentity(authTest.sessionIdentity(made.tokens)) };
}
async function invited(t: T, by: Someone, role: "organizer" | "queuer", email: string) {
  return await join(t, (await by.as.mutation(api.invStaff.invite, { name: "Sam", role })).token, email);
}

test("every staff function checks the role", async () => {
  const t = await setupWithEvent();
  const [owner, organizer, queuer] = [await staff(t, "owner"), await staff(t, "organizer"), await staff(t, "queuer")];
  const inviteId = await t.run(async (ctx) => await ctx.db.insert("invInvites", { tokenHash: "x", name: "S", role: "organizer", createdBy: owner.id, expiresAt: Date.now() + HOUR }));
  type Caller = Pick<T, "query" | "mutation">;
  const forOrganizers: ((c: Caller) => Promise<unknown>)[] = [
    (c) => c.query(api.invStaff.list, {}), (c) => c.query(api.invStaff.pendingInvites, {}),
    (c) => c.mutation(api.invStaff.invite, { name: "X", role: "queuer" }), (c) => c.mutation(api.invStaff.revokeInvite, { id: inviteId }),
    (c) => c.mutation(api.invStaff.addWithCode, { name: "X" }),
    (c) => c.mutation(api.invStaff.replaceCode, { id: queuer.id }), (c) => c.mutation(api.invStaff.turnOffCode, { id: queuer.id }),
  ];
  const forOwners: ((c: Caller) => Promise<unknown>)[] = [
    (c) => c.mutation(api.invStaff.changeRole, { id: queuer.id, role: "organizer" }), (c) => c.mutation(api.invStaff.remove, { id: queuer.id }),
    (c) => c.mutation(api.invStaff.invite, { name: "X", role: "organizer" }), (c) => c.mutation(api.invStaff.revokeInvite, { id: inviteId }),
  ];
  for (const call of [...forOrganizers, ...forOwners]) {
    await expect(call(t)).rejects.toThrow(/NOT_SIGNED_IN/);
    await expect(call(queuer.as)).rejects.toThrow(/NOT_ALLOWED/);
  }
  for (const call of forOwners) await expect(call(organizer.as)).rejects.toThrow(/NOT_ALLOWED/);
});

test("an invite gives its role once, for 48 hours, and lists never show a token or hash", async () => {
  const t = await setupWithEvent();
  const owner = await firstOwner(t);
  const made = await owner.as.mutation(api.invStaff.invite, { name: "  Sam  Lee ", role: "organizer" });
  expect(made.token).toMatch(/^[\w-]{43}$/);
  expect(Math.abs(made.expiresAt - Date.now() - 48 * HOUR)).toBeLessThan(5000);
  const listed = await owner.as.query(api.invStaff.pendingInvites, {});
  expect(listed).toMatchObject([{ name: "Sam Lee", role: "organizer", invitedBy: "Pat" }]);
  expect(Object.keys(listed[0]!).sort()).toEqual(["expiresAt", "id", "invitedBy", "name", "role"]);
  expect(JSON.stringify(await t.run(async (ctx) => [await ctx.db.query("invInvites").collect(), await ctx.db.query("invHistory").collect()]))).not.toContain(made.token);
  const sam = await join(t, made.token, "sam@example.com");
  expect(await sam.as.query(api.invAccounts.me, {})).toMatchObject({ role: "organizer", signsInWith: "email" });
  expect(await owner.as.query(api.invStaff.pendingInvites, {})).toEqual([]);
  await expect(join(t, made.token, "other@example.com")).rejects.toThrow(/has been used/);
});

test("an invite stops when turned off and after 48 hours", async () => {
  const t = await setupWithEvent();
  const owner = await firstOwner(t);
  const off = await owner.as.mutation(api.invStaff.invite, { name: "A", role: "queuer" });
  await owner.as.mutation(api.invStaff.revokeInvite, { id: (await owner.as.query(api.invStaff.pendingInvites, {}))[0]!.id });
  await expect(join(t, off.token, "a@example.com")).rejects.toThrow(/turned off/);
  const old = await owner.as.mutation(api.invStaff.invite, { name: "B", role: "queuer" });
  vi.useFakeTimers({ toFake: ["Date"], now: old.expiresAt });
  await expect(join(t, old.token, "b@example.com")).rejects.toThrow(/expired/);
});

test("organizers only see queuer invites", async () => {
  const t = await setupWithEvent();
  const owner = await staff(t, "owner"), organizer = await staff(t, "organizer");
  for (const role of ["organizer", "queuer"] as const) await owner.as.mutation(api.invStaff.invite, { name: role, role });
  expect((await organizer.as.query(api.invStaff.pendingInvites, {})).map((i) => i.role)).toEqual(["queuer"]);
  expect(await owner.as.query(api.invStaff.pendingInvites, {})).toHaveLength(2);
});

test("an event code works once shown, lasts until 12 hours after the event, and is never stored", async () => {
  const t = await setupWithEvent();
  const organizer = await staff(t, "organizer");
  const made = await organizer.as.mutation(api.invStaff.addWithCode, { name: "Robin" });
  expect(made.code).toMatch(/^[2-9A-Z]{4}-[2-9A-Z]{4}-[2-9A-Z]{4}$/);
  const { event, stored } = await t.run(async (ctx) => ({
    event: (await ctx.db.query("invEvent").first())!,
    stored: JSON.stringify([await ctx.db.query("invUsers").collect(), await ctx.db.query("invHistory").collect()]),
  }));
  expect(made.expiresAt).toBe(event.endsAt + 12 * HOUR);
  expect(stored).not.toContain(made.code);
  expect(stored).not.toContain(made.code.replaceAll("-", ""));
  const typed = ` ${made.code.toLowerCase().replaceAll("-", " ")} `;
  expect((await t.mutation(api.invAccounts.signInWithCode, { code: typed })).status).toBe("complete");
  vi.useFakeTimers({ toFake: ["Date"], now: made.expiresAt });
  expect((await t.mutation(api.invAccounts.signInWithCode, { code: made.code })).status).toBe("error");
  await expect((async () => {
    await t.run(async (ctx) => { await ctx.db.patch("invUsers", organizer.id, { codeExpiresAt: made.expiresAt + HOUR }); });
    await organizer.as.mutation(api.invStaff.addWithCode, { name: "Late" });
  })()).rejects.toThrow(/event is over/);
});

test("a new code, or turning it off, stops the old code and its open sessions at once", async () => {
  const t = await setupWithEvent();
  const organizer = await staff(t, "organizer");
  const use = async (code: string) => {
    const r = await t.mutation(api.invAccounts.signInWithCode, { code });
    return r.status === "complete" ? t.withIdentity(authTest.sessionIdentity(r.tokens)) : null;
  };
  const first = await organizer.as.mutation(api.invStaff.addWithCode, { name: "Robin" });
  const open = (await use(first.code))!;
  const { id } = (await open.query(api.invAccounts.me, {}))!;
  const second = await organizer.as.mutation(api.invStaff.replaceCode, { id });
  expect(await open.query(api.invAccounts.me, {})).toBeNull();
  expect(await use(first.code)).toBeNull();
  const reopened = (await use(second.code))!;
  await organizer.as.mutation(api.invStaff.turnOffCode, { id });
  expect(await reopened.query(api.invAccounts.me, {})).toBeNull();
  expect(await use(second.code)).toBeNull();
  const listed = await organizer.as.query(api.invStaff.list, {});
  expect(listed.find((p) => p.id === id)).toMatchObject({ active: true, signsInWith: "codeOff" });
});

test("organizers can't touch the sign-in of someone who uses an email, or of other organizers", async () => {
  const t = await setupWithEvent();
  const owner = await firstOwner(t);
  const organizer = await staff(t, "organizer"), other = await staff(t, "organizer");
  const queuer = await invited(t, owner, "queuer", "q@example.com");
  for (const id of [owner.id, queuer.id, other.id]) {
    await expect(organizer.as.mutation(api.invStaff.replaceCode, { id })).rejects.toThrow(/event code/);
    await expect(organizer.as.mutation(api.invStaff.turnOffCode, { id })).rejects.toThrow(/event code/);
  }
});

test("a role change counts at once, and turns off invites the person could no longer make", async () => {
  const t = await setupWithEvent();
  const owner = await firstOwner(t);
  const sam = await invited(t, owner, "organizer", "sam@example.com");
  const pending = await sam.as.mutation(api.invStaff.invite, { name: "Q", role: "queuer" });
  await owner.as.mutation(api.invStaff.changeRole, { id: sam.id, role: "queuer" });
  await expect(sam.as.query(api.invStaff.list, {})).rejects.toThrow(/NOT_ALLOWED/);
  await expect(join(t, pending.token, "q@example.com")).rejects.toThrow(/turned off/);
  await owner.as.mutation(api.invStaff.changeRole, { id: sam.id, role: "organizer" });
  expect(await sam.as.query(api.invStaff.list, {})).toHaveLength(2);
});

test("only an organizer can become an owner, and only with a confirmation", async () => {
  const t = await setupWithEvent();
  const owner = await firstOwner(t);
  const sam = await invited(t, owner, "queuer", "sam@example.com");
  const make = (role: "organizer" | "owner", confirmOwner?: boolean) => owner.as.mutation(api.invStaff.changeRole, { id: sam.id, role, ...(confirmOwner ? { confirmOwner } : {}) });
  await expect(make("owner", true)).rejects.toThrow(/organizer first/);
  await make("organizer");
  await expect(make("owner")).rejects.toThrow(/Confirm/);
  await make("owner", true);
  expect(await sam.as.query(api.invAccounts.me, {})).toMatchObject({ role: "owner" });
  const coded = await staff(t, "queuer");
  await expect(owner.as.mutation(api.invStaff.changeRole, { id: coded.id, role: "organizer" })).rejects.toThrow(/event code/);
});

test("removing someone stops their open session, their email, and their unused invites", async () => {
  const t = await setupWithEvent();
  const owner = await firstOwner(t);
  const sam = await invited(t, owner, "organizer", "sam@example.com");
  const pending = await sam.as.mutation(api.invStaff.invite, { name: "Q", role: "queuer" });
  await owner.as.mutation(api.invStaff.remove, { id: sam.id });
  await expect(sam.as.query(api.invStaff.list, {})).rejects.toThrow(/NOT_SIGNED_IN/);
  await expect(sam.as.mutation(api.invStaff.addWithCode, { name: "X" })).rejects.toThrow(/NOT_SIGNED_IN/);
  expect((await t.mutation(api.invAccounts.signIn, { email: "sam@example.com", password: PASSWORD })).status).toBe("error");
  await expect(join(t, pending.token, "q@example.com")).rejects.toThrow(/turned off/);
  // The name stays, the email goes, and the same email can be invited again as a new person.
  expect((await owner.as.query(api.invStaff.list, {})).find((p) => p.id === sam.id)).toEqual({ id: sam.id, name: "Sam", role: "organizer", active: false, signsInWith: "nothing" });
  const again = await invited(t, owner, "queuer", "sam@example.com");
  expect(again.id).not.toBe(sam.id);
  expect(await sam.as.query(api.invAccounts.me, {})).toBeNull();
});

test("the last owner can't be removed or demoted", async () => {
  const t = await setupWithEvent();
  const owner = await firstOwner(t);
  await invited(t, owner, "organizer", "sam@example.com");
  await expect(owner.as.mutation(api.invStaff.remove, { id: owner.id })).rejects.toThrow(/at least one owner/);
  await expect(owner.as.mutation(api.invStaff.changeRole, { id: owner.id, role: "organizer" })).rejects.toThrow(/at least one owner/);
});

test.each(["each other", "themselves"])("two owners removing %s at the same moment leave one", async (who) => {
  for (const act of ["remove", "demote"] as const) {
    const t = await setupWithEvent();
    const one = await staff(t, "owner"), two = await staff(t, "owner");
    const end = (by: Someone, id: Id<"invUsers">) => act === "remove"
      ? by.as.mutation(api.invStaff.remove, { id }) : by.as.mutation(api.invStaff.changeRole, { id, role: "queuer" });
    const results = await Promise.allSettled(who === "each other" ? [end(one, two.id), end(two, one.id)] : [end(one, one.id), end(two, two.id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const owners = await t.run(async (ctx) => (await ctx.db.query("invUsers").collect()).filter((u) => u.active && u.role === "owner"));
    expect(owners).toHaveLength(1);
  }
});

test("only owners see emails, and nobody sees hashes", async () => {
  const t = await setupWithEvent();
  const owner = await firstOwner(t);
  const sam = await invited(t, owner, "organizer", "Sam@Example.com");
  expect((await owner.as.query(api.invStaff.list, {})).find((p) => p.id === sam.id)?.email).toBe("sam@example.com");
  const seen = await sam.as.query(api.invStaff.list, {});
  for (const p of seen) expect(Object.keys(p).sort()).toEqual(["active", "id", "name", "role", "signsInWith"]);
  process.env.DATA_KEY = `9:${btoa("q".repeat(32))}`; // the old key is lost: the page still opens
  expect((await owner.as.query(api.invStaff.list, {})).find((p) => p.id === sam.id)?.email).toBeUndefined();
});

test("the staff list has a limit, counting invites not used yet", async () => {
  const t = await setupWithEvent();
  const owner = await staff(t, "owner");
  await t.run(async (ctx) => {
    for (let i = 0; i < MAX_PEOPLE - 2; i++) await ctx.db.insert("invUsers", { name: `P${i}`, role: "queuer", active: false, cryptoId: `${i}` });
  });
  await owner.as.mutation(api.invStaff.invite, { name: "Last", role: "queuer" });
  await expect(owner.as.mutation(api.invStaff.invite, { name: "Over", role: "queuer" })).rejects.toThrow(/full/);
  await expect(owner.as.mutation(api.invStaff.addWithCode, { name: "Over" })).rejects.toThrow(/full/);
});

test("names are cleaned", async () => {
  const t = await setupWithEvent();
  const owner = await staff(t, "owner");
  for (const name of ["", "   ", "x".repeat(61)]) {
    await expect(owner.as.mutation(api.invStaff.addWithCode, { name })).rejects.toThrow(/INVALID/);
    await expect(owner.as.mutation(api.invStaff.invite, { name, role: "queuer" })).rejects.toThrow(/INVALID/);
  }
});
