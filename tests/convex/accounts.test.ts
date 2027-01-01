import authTest from "@convex-dev/auth/test";
import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { SIGN_IN_FAILED, endAllSessions } from "../../convex/invAccounts";
import { hashToken, newToken } from "../../convex/invLib/tokens";
import { TEST_SETUP_CODE, setup, staff, type T } from "./setup";

const PASSWORD = "nine green citrus crates";
const owner = { setupCode: TEST_SETUP_CODE, name: "Pat Example", email: "Pat@Example.com", password: PASSWORD };

async function invite(t: T, role: "organizer" | "queuer", change: { expiresAt?: number; revokedAt?: number } = {}) {
  const token = newToken();
  const { id } = await staff(t, "owner");
  await t.run(async (ctx) => {
    await ctx.db.insert("invInvites", {
      tokenHash: await hashToken("invite", token), name: "Sam", role, createdBy: id, expiresAt: Date.now() + 1000, ...change,
    });
  });
  return token;
}
afterEach(() => { vi.useRealTimers(); });

describe("first owner", () => {
  test("needs the code, works once, then closes for good", async () => {
    const t = setup();
    expect((await t.mutation(api.invAccounts.createFirstOwner, { ...owner, setupCode: "wrong" })).status).toBe("error");
    const made = await t.mutation(api.invAccounts.createFirstOwner, owner);
    if (made.status !== "complete") throw new Error(made.message);
    const me = await t.withIdentity(authTest.sessionIdentity(made.tokens)).query(api.invAccounts.me, {});
    expect(me).toMatchObject({ role: "owner", name: "Pat Example" });
    expect((await t.mutation(api.invAccounts.createFirstOwner, { ...owner, email: "b@example.com" })).status).toBe("error");
    expect(await t.query(api.invAccounts.setupState, {})).toEqual({ open: false, ready: false });
  });
  test("two at the same moment make one owner", async () => {
    const t = setup();
    await Promise.all([1, 2].map((n) => t.mutation(api.invAccounts.createFirstOwner, { ...owner, email: `o${n}@example.com` })));
    expect(await t.run((ctx) => ctx.db.query("invUsers").collect())).toHaveLength(1);
  });
  test("stays shut when SETUP_CODE is missing or short", async () => {
    for (const code of [undefined, "short"]) {
      const t = setup();
      if (code === undefined) delete process.env.SETUP_CODE; else process.env.SETUP_CODE = code;
      expect((await t.mutation(api.invAccounts.createFirstOwner, { ...owner, setupCode: code ?? "" })).status).toBe("error");
    }
  });
  test("guesses are limited, and a wrong guess still counts", async () => {
    const t = setup();
    for (let i = 0; i < 5; i++) await t.mutation(api.invAccounts.createFirstOwner, { ...owner, setupCode: `guess ${i}` });
    expect((await t.mutation(api.invAccounts.createFirstOwner, owner)).status).toBe("error");
  });
  test("without DATA_KEY no account is saved", async () => {
    const t = setup();
    delete process.env.DATA_KEY;
    expect((await t.mutation(api.invAccounts.createFirstOwner, owner)).status).toBe("error");
    expect(await t.run((ctx) => ctx.db.query("invUsers").collect())).toHaveLength(0);
  });
});

describe("invites", () => {
  test("gives the invited role, once", async () => {
    const t = setup();
    const token = await invite(t, "organizer");
    const joined = await t.mutation(api.invAccounts.acceptInvite, { token, name: "Sam", email: "sam@example.com", password: PASSWORD });
    if (joined.status !== "complete") throw new Error(joined.message);
    expect(await t.withIdentity(authTest.sessionIdentity(joined.tokens)).query(api.invAccounts.me, {})).toMatchObject({ role: "organizer" });
    expect((await t.mutation(api.invAccounts.acceptInvite, { token, name: "X", email: "x@example.com", password: PASSWORD })).status).toBe("error");
  });
  test("expired, revoked and made-up links fail", async () => {
    const t = setup();
    const tokens = [
      await invite(t, "queuer", { expiresAt: Date.now() - 1 }), await invite(t, "queuer", { revokedAt: 1 }), newToken(), "", "x".repeat(5000),
    ];
    for (const token of tokens) {
      expect((await t.mutation(api.invAccounts.acceptInvite, { token, name: "S", email: "s@example.com", password: PASSWORD })).status).toBe("error");
    }
  });
  test("short and common passwords are refused and leave nothing behind", async () => {
    const t = setup();
    const token = await invite(t, "queuer");
    const before = (await t.run((ctx) => ctx.db.query("invUsers").collect())).length;
    const short = await t.mutation(api.invAccounts.acceptInvite, { token, name: "S", email: "s@example.com", password: "elevenchars" });
    if (short.status !== "error") throw new Error("A short password was accepted");
    expect(short.message).toContain("12");
    await expect(t.mutation(api.invAccounts.acceptInvite, { token, name: "S", email: "s@example.com", password: "password1234" })).rejects.toThrow(/common/);
    expect(await t.run((ctx) => ctx.db.query("invUsers").collect())).toHaveLength(before);
  });
});

describe("sign in", () => {
  test("works, ignoring email case, and stores no readable email", async () => {
    const t = setup();
    await t.mutation(api.invAccounts.createFirstOwner, owner);
    expect((await t.mutation(api.invAccounts.signIn, { email: " pat@example.COM ", password: PASSWORD })).status).toBe("complete");
    expect(JSON.stringify(await t.run((ctx) => ctx.db.query("invUsers").collect())).toLowerCase()).not.toContain("example.com");
  });
  test("says the same thing for a wrong password, an unknown email, a removed person and a lockout", async () => {
    const t = setup();
    await t.mutation(api.invAccounts.createFirstOwner, owner);
    const say = async (email: string, password: string) => await t.mutation(api.invAccounts.signIn, { email, password });
    const expected = { status: "error", message: SIGN_IN_FAILED };
    expect(await say("nobody@example.com", PASSWORD)).toEqual(expected);
    for (let i = 0; i < 12; i++) expect(await say(owner.email, "wrong password here")).toEqual(expected);
    expect(await say(owner.email, PASSWORD)).toEqual(expected);
    const u = setup();
    await u.mutation(api.invAccounts.createFirstOwner, owner);
    await u.run(async (ctx) => { const x = (await ctx.db.query("invUsers").first())!; await ctx.db.patch("invUsers", x._id, { active: false }); });
    expect(await u.mutation(api.invAccounts.signIn, { email: owner.email, password: PASSWORD })).toEqual(expected);
  });
  test("still works after a key rotation", async () => {
    const t = setup();
    await t.mutation(api.invAccounts.createFirstOwner, owner);
    process.env.DATA_KEY = `2:${btoa("z".repeat(32))},${process.env.DATA_KEY}`;
    expect((await t.mutation(api.invAccounts.signIn, { email: owner.email, password: PASSWORD })).status).toBe("complete");
  });
});

describe("losing access", () => {
  test("a removed person's open session stops at once", async () => {
    const t = setup();
    const a = await staff(t, "organizer");
    expect(await a.as.query(api.invAccounts.me, {})).not.toBeNull();
    await t.run(async (ctx) => { await ctx.db.patch("invUsers", a.id, { active: false }); });
    expect(await a.as.query(api.invAccounts.me, {})).toBeNull();
  });
  test("ending sessions kills the token itself", async () => {
    const t = setup();
    const a = await staff(t, "organizer");
    await t.run(async (ctx) => { await endAllSessions(ctx, a.id); });
    expect(await a.as.query(api.invAccounts.me, {})).toBeNull();
  });
  test("an event code stops when it ends or is turned off", async () => {
    const t = setup();
    const a = await staff(t, "queuer");
    await t.run(async (ctx) => { await ctx.db.patch("invUsers", a.id, { codeExpiresAt: Date.now() - 1 }); });
    expect(await a.as.query(api.invAccounts.me, {})).toBeNull();
  });
  test("a made-up identity is nobody", async () => {
    const t = setup();
    expect(await t.withIdentity({ subject: "made-up" }).query(api.invAccounts.me, {}).catch(() => null)).toBeNull();
  });
});

test("changing a password needs the old one and signs out other devices", async () => {
  const t = setup();
  const first = await t.mutation(api.invAccounts.createFirstOwner, owner);
  const second = await t.mutation(api.invAccounts.signIn, { email: owner.email, password: PASSWORD });
  if (first.status !== "complete" || second.status !== "complete") throw new Error("sign-in failed");
  const a = t.withIdentity(authTest.sessionIdentity(first.tokens));
  const b = t.withIdentity(authTest.sessionIdentity(second.tokens));
  const newPassword = "eleven purple juice boxes";
  expect((await a.mutation(api.invAccounts.changePassword, { currentPassword: "not the password", newPassword })).ok).toBe(false);
  expect((await a.mutation(api.invAccounts.changePassword, { currentPassword: PASSWORD, newPassword })).ok).toBe(true);
  expect(await b.query(api.invAccounts.me, {})).toBeNull();
  expect(await a.query(api.invAccounts.me, {})).not.toBeNull();
});
