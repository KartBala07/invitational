import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { internal } from "../../convex/_generated/api";
import { CONTACT_RETENTION_MS, DAY } from "../../convex/invLib/time";
import { setup, setupWithEvent, type T } from "./setup";

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(Date.parse("2027-01-01T12:00:00Z")); });
afterEach(() => { vi.useRealTimers(); });

const addContacts = (t: T, count: number) => t.run(async (ctx) => {
  for (let i = 0; i < count; i++) await ctx.db.insert("invContacts", { source: "registration", cryptoId: `c${i}`, nameEnc: "x", createdAt: Date.now() });
});
const contacts = (t: T) => t.run(async (ctx) => (await ctx.db.query("invContacts").collect()).length);
const event = (t: T) => t.run(async (ctx) => (await ctx.db.query("invEvent").first())!);
const deletions = (t: T) => t.run(async (ctx) => (await ctx.db.query("invHistory").collect()).filter((h) => h.action === "Deleted team contact details"));
async function clean(t: T) {
  await t.mutation(internal.invRetention.deleteContacts, {});
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}
const team = (number: number) => ({
  number, name: `Made-up team ${number}`, status: "accepted" as const, requestedAt: 0, needs: "Ramp for Sam", notes: "Call Sam",
  feeReceived: true, formsReceived: false, checkIn: "none" as const, headcount: 9,
});

test("day 29 keeps, day 30 deletes", async () => {
  const t = await setupWithEvent();
  await addContacts(t, 3);
  const { endsAt } = await event(t);
  vi.setSystemTime(endsAt + 29 * DAY);
  await clean(t);
  expect(await contacts(t)).toBe(3);
  vi.setSystemTime(endsAt + CONTACT_RETENTION_MS - 1);
  await clean(t);
  expect(await contacts(t)).toBe(3);
  expect((await event(t)).contactsDeletedAt).toBeUndefined();
  vi.setSystemTime(endsAt + CONTACT_RETENTION_MS);
  await clean(t);
  expect(await contacts(t)).toBe(0);
  expect((await event(t)).contactsDeletedAt).toBeGreaterThanOrEqual(endsAt + CONTACT_RETENTION_MS);
});

test("deletes more than one batch and clears free text, keeping the rest", async () => {
  const t = await setupWithEvent();
  await addContacts(t, 250);
  await t.run(async (ctx) => {
    const contactId = (await ctx.db.query("invContacts").first())!._id;
    for (let i = 0; i < 120; i++) {
      await ctx.db.insert("invTeams", team(9000 + i));
      await ctx.db.insert("invCheckIns", { teamNumber: 9000 + i, headcount: 9, needs: "Ramp for Sam", contactId, status: "waiting", submittedAt: 0, submitKey: `k${i}` });
    }
    await ctx.db.insert("invUsers", { name: "Made-up Organizer", role: "organizer", active: true, cryptoId: "u", emailEnc: "x" });
  });
  vi.setSystemTime((await event(t)).endsAt + CONTACT_RETENTION_MS);
  await clean(t);
  expect(await contacts(t)).toBe(0);
  const left = await t.run(async (ctx) => ({ teams: await ctx.db.query("invTeams").collect(), checkIns: await ctx.db.query("invCheckIns").collect(), staff: await ctx.db.query("invUsers").collect() }));
  expect(left.teams).toHaveLength(120);
  expect(left.teams.every((x) => x.needs === undefined && x.notes === undefined && x.headcount === 9 && x.name !== "")).toBe(true);
  expect(left.checkIns).toHaveLength(120);
  expect(left.checkIns.every((x) => x.needs === undefined && x.contactId === undefined && x.headcount === 9)).toBe(true);
  expect(left.staff[0]!.emailEnc).toBe("x");
  expect(JSON.stringify(await deletions(t))).not.toContain("Sam");
});

test("a second run does nothing, and a contact added later goes on the next run", async () => {
  const t = await setupWithEvent();
  await addContacts(t, 1);
  vi.setSystemTime((await event(t)).endsAt + CONTACT_RETENTION_MS);
  await clean(t);
  const first = (await event(t)).contactsDeletedAt;
  vi.setSystemTime(Date.now() + DAY);
  await clean(t);
  expect((await event(t)).contactsDeletedAt).toBe(first);
  expect(await deletions(t)).toHaveLength(1);
  await addContacts(t, 1);
  vi.setSystemTime(Date.now() + DAY);
  await clean(t);
  expect(await contacts(t)).toBe(0);
  expect(await deletions(t)).toHaveLength(2);
});

test("moving the event later postpones it, even between batches", async () => {
  const t = await setupWithEvent();
  await addContacts(t, 150);
  const e = await event(t);
  vi.setSystemTime(e.endsAt + CONTACT_RETENTION_MS);
  await t.mutation(internal.invRetention.deleteContacts, {});
  expect(await contacts(t)).toBe(50);
  await t.run(async (ctx) => { await ctx.db.patch("invEvent", e._id, { endsAt: e.endsAt + 7 * DAY }); });
  await t.finishAllScheduledFunctions(vi.runAllTimers);
  expect(await contacts(t)).toBe(50);
  vi.setSystemTime(e.endsAt + 7 * DAY + CONTACT_RETENTION_MS);
  await clean(t);
  expect(await contacts(t)).toBe(0);
});

test("with no event it does nothing", async () => {
  const t = setup();
  await addContacts(t, 1);
  vi.setSystemTime(Date.now() + 400 * DAY);
  await clean(t);
  expect(await contacts(t)).toBe(1);
});

test("links go 30 days after they stop working, and live ones stay", async () => {
  const t = await setupWithEvent();
  const now = Date.now();
  await t.run(async (ctx) => {
    const createdBy = await ctx.db.insert("invUsers", { name: "Made-up Owner", role: "owner", active: true, cryptoId: "u" });
    const teamId = await ctx.db.insert("invTeams", team(9991));
    const far = now + 400 * DAY;
    const invite = { role: "queuer" as const, createdBy, expiresAt: far };
    for (let i = 0; i < 130; i++) await ctx.db.insert("invInvites", { ...invite, tokenHash: `old${i}`, name: "expired", expiresAt: now + DAY });
    await ctx.db.insert("invInvites", { ...invite, tokenHash: "a", name: "used", usedAt: now });
    await ctx.db.insert("invInvites", { ...invite, tokenHash: "b", name: "used lately", usedAt: now + 20 * DAY });
    await ctx.db.insert("invInvites", { ...invite, tokenHash: "c", name: "live" });
    for (const [tokenHash, revokedAt] of [["off", now], ["on", undefined]] as const) {
      await ctx.db.insert("invCheckInCodes", { tokenHash, createdAt: now, createdBy, expiresAt: far, ...(revokedAt ? { revokedAt } : {}) });
      await ctx.db.insert("invTeamLinks", { tokenHash, teamId, createdAt: now, expiresAt: far, ...(revokedAt ? { revokedAt } : {}) });
    }
  });
  const run = async () => { await t.mutation(internal.invRetention.deleteOldLinks, {}); await t.finishAllScheduledFunctions(vi.runAllTimers); };
  const left = () => t.run(async (ctx) => ({
    invites: (await ctx.db.query("invInvites").collect()).map((x) => x.name),
    codes: (await ctx.db.query("invCheckInCodes").collect()).map((x) => x.tokenHash),
    links: (await ctx.db.query("invTeamLinks").collect()).map((x) => x.tokenHash),
  }));
  vi.setSystemTime(now + 29 * DAY);
  await run();
  expect((await left()).invites).toHaveLength(133);
  vi.setSystemTime(now + 32 * DAY);
  await run();
  expect(await left()).toEqual({ invites: ["used lately", "live"], codes: ["on"], links: ["on"] });
});
