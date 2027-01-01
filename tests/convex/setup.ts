/// <reference types="vite/client" />
import authTest from "@convex-dev/auth/test";
import passwordTest from "@convex-dev/auth/components/password/test";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import staticHostingTest from "@convex-dev/static-hosting/test";
import { convexTest } from "convex-test";
import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import { ensureEvent } from "../../convex/invEvent";
import { hashToken } from "../../convex/invLib/tokens";
import schema from "../../convex/schema";

const modules = import.meta.glob("../../convex/**/*.{ts,js}");

/** A test key. Not used anywhere real. */
export const TEST_KEY = `1:${btoa("k".repeat(32))}`;
export const TEST_SETUP_CODE = "a made-up setup phrase for tests";

export function setup() {
  process.env.DATA_KEY = TEST_KEY;
  process.env.SETUP_CODE = TEST_SETUP_CODE;
  process.env.CONVEX_CLOUD_URL = "https://test.convex.cloud";
  process.env.CONVEX_SITE_URL = "https://test.convex.site";
  const t = convexTest(schema, modules);
  authTest.registerCore(t);
  passwordTest.registerPassword(t);
  rateLimiterTest.register(t);
  staticHostingTest.register(t);
  return t;
}
export type T = ReturnType<typeof setup>;

/** A backend with the default event row, far enough ahead that nothing has expired. */
export async function setupWithEvent() {
  const t = setup();
  await t.run(async (ctx) => { await ensureEvent(ctx); });
  return t;
}

let counter = 0;
/** A really signed-in staff member with the given role (through an event code, then the role is set). */
export async function staff(t: T, role: Doc<"invUsers">["role"] = "organizer", name = `Test ${role} ${++counter}`) {
  // Unique per person, and only characters real codes use: base 20 in letters that are all allowed.
  const n = ++counter;
  const code = `TESTCDE${[0, 1, 2, 3, 4].map((i) => "ABCDEFGHJKMNPQRSTVWX"[Math.floor(n / 20 ** i) % 20]).join("")}`;
  const id = await t.run(async (ctx) =>
    ctx.db.insert("invUsers", {
      name, role: "queuer", active: true, cryptoId: `test-${counter}`,
      codeHash: await hashToken("eventcode", code), codeExpiresAt: Date.now() + 365 * 24 * 3600_000,
    }),
  );
  const result = await t.mutation(api.invAccounts.signInWithCode, { code });
  if (result.status !== "complete") throw new Error(`Test sign-in failed: ${result.message}`);
  await t.run(async (ctx) => { await ctx.db.patch("invUsers", id, { role }); });
  return { id, as: t.withIdentity(authTest.sessionIdentity(result.tokens)) };
}
