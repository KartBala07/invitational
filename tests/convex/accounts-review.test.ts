/** Found while reviewing the sign-in core. */
import { beforeEach, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { SIGN_IN_FAILED } from "../../convex/invAccounts";
import { hashToken, newToken } from "../../convex/invLib/tokens";
import { TEST_SETUP_CODE, setup, staff } from "./setup";

const work = vi.hoisted(() => ({ hashes: 0 }));
vi.mock("password-hash-wasm/argon2id", async (original) => {
  const real = await original<typeof import("password-hash-wasm/argon2id")>();
  return {
    ...real,
    hashPassword: (...args: Parameters<typeof real.hashPassword>) => { work.hashes++; return real.hashPassword(...args); },
    verifyPassword: (...args: Parameters<typeof real.verifyPassword>) => { work.hashes++; return real.verifyPassword(...args); },
  };
});
const PASSWORD = "nine green citrus crates";
const owner = { setupCode: TEST_SETUP_CODE, name: "Pat Example", email: "pat@example.com", password: PASSWORD };
beforeEach(() => { work.hashes = 0; });

test.each(["x", "seven77", " padded with a space", "x".repeat(150), "a wrong but long password"])(
  "a failed sign-in does the same hashing whether or not the email has an account (%#)", async (password) => {
    const t = setup();
    await t.mutation(api.invAccounts.createFirstOwner, owner);
    for (const email of [owner.email, "nobody@example.com"]) {
      // Past 5 tries the password component stops hashing. Past 8, both are refused alike.
      for (let i = 0; i < 8; i++) {
        work.hashes = 0;
        expect(await t.mutation(api.invAccounts.signIn, { email, password })).toEqual({ status: "error", message: SIGN_IN_FAILED });
        expect(work.hashes, `${email}, try ${i + 1}`).toBe(1);
      }
    }
  });

test("a setup code padded with spaces is still too short", async () => {
  const t = setup();
  process.env.SETUP_CODE = `abc${" ".repeat(30)}`;
  expect(await t.query(api.invAccounts.setupState, {})).toEqual({ open: true, ready: false, missing: ["SETUP_CODE"] });
  expect((await t.mutation(api.invAccounts.createFirstOwner, { ...owner, setupCode: "abc" })).status).toBe("error");
});

test("the setup page can name exactly what is missing, and never its value", async () => {
  const t = setup();
  expect(await t.query(api.invAccounts.setupState, {})).toEqual({ open: true, ready: true, missing: [] });
  process.env.DATA_KEY = "1:not-a-key";
  delete process.env.SETUP_CODE;
  expect(await t.query(api.invAccounts.setupState, {})).toEqual({ open: true, ready: false, missing: ["SETUP_CODE", "DATA_KEY"] });
});

test("an invite says who it is for only to someone holding it, and only while it works", async () => {
  const t = setup();
  const { id } = await staff(t, "owner");
  const token = newToken();
  const inviteId = await t.run(async (ctx) => await ctx.db.insert("invInvites", {
    tokenHash: await hashToken("invite", token), name: "Sam", role: "queuer", createdBy: id, expiresAt: Date.now() + 60_000,
  }));
  expect(await t.query(api.invAccounts.inviteInfo, { token })).toEqual({ name: "Sam", role: "queuer" });
  expect(await t.query(api.invAccounts.inviteInfo, { token: newToken() })).toBeNull();
  await t.run(async (ctx) => { await ctx.db.patch("invInvites", inviteId, { revokedAt: 1 }); });
  expect(await t.query(api.invAccounts.inviteInfo, { token })).toBeNull();
});
