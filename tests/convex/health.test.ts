import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { securityHeaders } from "../../convex/invLib/headers";
import { CONTACT_RETENTION_MS, DAY, HOUR } from "../../convex/invLib/time";
import { setup, setupWithEvent, type T } from "./setup";

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(Date.parse("2027-01-01T12:00:00Z")); });
afterEach(() => { vi.useRealTimers(); });
const get = async (t: T) => {
  const reply = await t.fetch("/api/health");
  return { reply, body: await reply.json() as Record<string, unknown> };
};
const addContact = (t: T) => t.run(async (ctx) => { await ctx.db.insert("invContacts", { source: "team", cryptoId: "secret-id", nameEnc: "secret-name", createdAt: 0 }); });

test("a fresh app is healthy, and the reply holds only the named fields", async () => {
  const { reply, body } = await get(setup());
  expect(reply.status).toBe(200);
  expect(body).toEqual({ ok: true, database: true, encryption: true, setup: "open", contactsOverdue: false, build: "none" });
  for (const [name, value] of Object.entries(securityHeaders("data"))) expect(reply.headers.get(name)).toBe(value);
  expect(reply.headers.get("Cache-Control")).toBe("no-store");
});

test("says when setup is closed", async () => {
  const t = setup();
  await t.run(async (ctx) => { await ctx.db.insert("invSetup", { key: "setup", closedAt: 1 }); });
  expect((await get(t)).body.setup).toBe("closed");
});

test.each([undefined, "", "not a key"])("is 503 without a working key, and never shows it (%#)", async (key) => {
  const t = setup();
  if (key === undefined) delete process.env.DATA_KEY; else process.env.DATA_KEY = key;
  const { reply, body } = await get(t);
  expect(reply.status).toBe(503);
  expect(body).toMatchObject({ ok: false, database: true, encryption: false });
  expect(JSON.stringify(body)).not.toContain("not a key");
});

test("is 503 when the database can't answer, without saying why", async () => {
  const t = setup();
  await t.run(async (ctx) => { // two events break the one-row rule, which makes the query throw
    const row = { key: "event" as const, name: "a", venue: "", date: "2027-01-01", timeZone: "UTC", teamCap: 1, arrivalInfo: "", registrationOpen: false, startsAt: 0, endsAt: 1, isDemo: false };
    await ctx.db.insert("invEvent", row); await ctx.db.insert("invEvent", row);
  });
  const { reply, body } = await get(t);
  expect(reply.status).toBe(503);
  expect(body).toEqual({ ok: false, database: false, encryption: true, setup: "closed", contactsOverdue: false, build: "none" });
});

test("contacts are overdue only once the daily job must have run", async () => {
  const t = await setupWithEvent();
  await addContact(t);
  const due = (await t.run(async (ctx) => (await ctx.db.query("invEvent").first())!.endsAt)) + CONTACT_RETENTION_MS;
  vi.setSystemTime(due + DAY);
  expect((await get(t)).body.contactsOverdue).toBe(false);
  vi.setSystemTime(due + 27 * HOUR);
  const { body } = await get(t);
  expect(body.contactsOverdue).toBe(true);
  expect(JSON.stringify(body)).not.toContain("secret");
  // One that arrived after the deletion gets a day too.
  await t.run(async (ctx) => { await ctx.db.delete("invContacts", (await ctx.db.query("invContacts").first())!._id); });
  await addContact(t);
  expect((await get(t)).body.contactsOverdue).toBe(false);
});
