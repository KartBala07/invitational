import { afterEach, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { getEvent } from "../../convex/invEvent";
import { DAY, HOUR, dayBounds } from "../../convex/invLib/time";
import { setupWithEvent, staff, type T } from "./setup";

afterEach(() => { vi.useRealTimers(); });
const event = async (t: T) => (await t.run((ctx) => getEvent(ctx)))!;
const inDays = (n: number) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);

test("organizers can read and change settings; queuers and strangers can't", async () => {
  const t = await setupWithEvent();
  const queuer = await staff(t, "queuer");
  for (const [who, error] of [[t, /NOT_SIGNED_IN/], [queuer.as, /NOT_ALLOWED/]] as const) {
    await expect(who.query(api.invEvent.settings, {})).rejects.toThrow(error);
    await expect(who.mutation(api.invEvent.updateSettings, { name: "X" })).rejects.toThrow(error);
  }
  for (const role of ["organizer", "owner"] as const) {
    const { as } = await staff(t, role);
    await as.mutation(api.invEvent.updateSettings, { name: ` ${role}  cup `, registrationOpen: false });
    expect(await as.query(api.invEvent.settings, {})).toMatchObject({ name: `${role} cup`, registrationOpen: false, teamCap: 12, teamsPayFee: false });
  }
});

test("bad values are refused and change nothing", async () => {
  const t = await setupWithEvent();
  const { as } = await staff(t, "organizer");
  const before = await event(t);
  for (const bad of [
    { name: "" }, { name: "x".repeat(81) }, { venue: " " }, { arrivalInfo: "x".repeat(501) },
    { teamCap: 0 }, { teamCap: 201 }, { teamCap: 1.5 }, { teamCap: NaN },
    { date: "2027-02-30" }, { date: "soon" }, { date: inDays(-3) }, { date: inDays(900) },
    { timeZone: "Mars/Base" }, { timeZone: "" }, { timeZone: "x".repeat(1000) },
    { name: "Fine", date: "nope" },
  ]) await expect(as.mutation(api.invEvent.updateSettings, bad)).rejects.toThrow(/INVALID/);
  expect(await event(t)).toEqual(before);
});

test("the team limit can't go below the accepted teams", async () => {
  const t = await setupWithEvent();
  const { as } = await staff(t, "organizer");
  await t.run(async (ctx) => {
    for (const [i, status] of (["accepted", "accepted", "accepted", "waitlisted"] as const).entries()) {
      await ctx.db.insert("invTeams", { number: 9980 + i, name: "T", status, requestedAt: 0, feeReceived: false, formsReceived: false, checkIn: "none" });
    }
  });
  await expect(as.mutation(api.invEvent.updateSettings, { teamCap: 2 })).rejects.toThrow(/3 teams are already accepted/);
  await as.mutation(api.invEvent.updateSettings, { teamCap: 3 });
  expect((await event(t)).teamCap).toBe(3);
});

async function addAccess(t: T, by: Awaited<ReturnType<typeof staff>>) {
  const now = Date.now();
  return await t.run(async (ctx) => {
    const teamId = await ctx.db.insert("invTeams", { number: 9980, name: "T", status: "accepted", requestedAt: 0, feeReceived: false, formsReceived: false, checkIn: "none" });
    const kinds = { live: { expiresAt: now + DAY }, ended: { expiresAt: now - 1 }, off: { expiresAt: now + DAY, revokedAt: now - 1 } };
    const rows = [];
    for (const [kind, x] of Object.entries(kinds)) {
      rows.push({
        kind, was: x.expiresAt,
        code: await ctx.db.insert("invCheckInCodes", { tokenHash: `c${kind}`, createdAt: now, createdBy: by.id, ...x }),
        link: await ctx.db.insert("invTeamLinks", { teamId, tokenHash: `l${kind}`, createdAt: now, ...x }),
        tv: await ctx.db.insert("invTvs", { name: "TV", approvedBy: by.id, approvedAt: now, ...x }),
      });
    }
    return rows;
  });
}

test("moving the date moves the day and everything live, and brings nothing back", async () => {
  const t = await setupWithEvent();
  const by = await staff(t, "organizer");
  const robin = await by.as.mutation(api.invStaff.addWithCode, { name: "Robin" });
  const ended = await staff(t, "queuer");
  await t.run(async (ctx) => { await ctx.db.patch("invUsers", ended.id, { codeExpiresAt: 5 }); });
  const rows = await addAccess(t, by);
  await t.run(async (ctx) => { await ctx.db.patch("invEvent", (await getEvent(ctx))!._id, { contactsDeletedAt: 1 }); });
  for (const date of [inDays(90), inDays(10)]) {
    await by.as.mutation(api.invEvent.updateSettings, { date });
    const e = await event(t);
    expect(e).toMatchObject({ date, ...dayBounds(date, e.timeZone) });
    expect(e.contactsDeletedAt).toBeUndefined();
    await t.run(async (ctx) => {
      for (const r of rows) {
        const live = r.kind === "live";
        expect((await ctx.db.get("invCheckInCodes", r.code))!.expiresAt).toBe(live ? e.endsAt + 6 * HOUR : r.was);
        expect((await ctx.db.get("invTeamLinks", r.link))!.expiresAt).toBe(live ? e.endsAt : r.was);
        expect((await ctx.db.get("invTvs", r.tv))!.expiresAt).toBe(live ? e.endsAt + 12 * HOUR : r.was);
      }
      const people = await ctx.db.query("invUsers").collect();
      expect(people.find((p) => p.name === "Robin")!.codeExpiresAt).toBe(e.endsAt + 12 * HOUR);
      expect(people.find((p) => p._id === ended.id)!.codeExpiresAt).toBe(5);
    });
  }
  expect((await t.mutation(api.invAccounts.signInWithCode, { code: robin.code })).status).toBe("complete");
});

test("a TV approved late on the day still gets 12 hours", async () => {
  const t = await setupWithEvent();
  const by = await staff(t, "organizer");
  const approvedAt = (await event(t)).endsAt + 60 * DAY;
  const tv = await t.run((ctx) => ctx.db.insert("invTvs", { name: "TV", approvedBy: by.id, approvedAt, expiresAt: approvedAt + DAY }));
  await by.as.mutation(api.invEvent.updateSettings, { date: inDays(5) });
  expect((await t.run((ctx) => ctx.db.get("invTvs", tv)))!.expiresAt).toBe(approvedAt + 12 * HOUR);
});

test("a time zone change moves the day; other changes don't touch expiries", async () => {
  const t = await setupWithEvent();
  const by = await staff(t, "organizer");
  const rows = await addAccess(t, by);
  await by.as.mutation(api.invEvent.updateSettings, { venue: "Somewhere else" });
  expect((await t.run((ctx) => ctx.db.get("invTeamLinks", rows[0]!.link)))!.expiresAt).toBe(rows[0]!.was);
  await by.as.mutation(api.invEvent.updateSettings, { timeZone: "America/New_York" });
  const e = await event(t);
  expect(e).toMatchObject(dayBounds(e.date, "America/New_York"));
});

test("more team links than fit in one go all move", async () => {
  vi.useFakeTimers();
  const t = await setupWithEvent();
  const by = await staff(t, "organizer");
  await t.run(async (ctx) => {
    const teamId = await ctx.db.insert("invTeams", { number: 9980, name: "T", status: "accepted", requestedAt: 0, feeReceived: false, formsReceived: false, checkIn: "none" });
    for (let i = 0; i < 1100; i++) await ctx.db.insert("invTeamLinks", { teamId, tokenHash: `${i}`, createdAt: 0, expiresAt: Date.now() + DAY });
  });
  await by.as.mutation(api.invEvent.updateSettings, { date: inDays(40) });
  await t.finishAllScheduledFunctions(() => vi.runAllTimers());
  const { endsAt } = await event(t);
  expect((await t.run((ctx) => ctx.db.query("invTeamLinks").collect())).every((l) => l.expiresAt === endsAt)).toBe(true);
});

test("the day after the event, other settings can still change", async () => {
  const t = await setupWithEvent();
  const by = await staff(t, "organizer");
  vi.useFakeTimers({ toFake: ["Date"], now: (await event(t)).endsAt + DAY });
  await by.as.mutation(api.invEvent.updateSettings, { registrationOpen: false });
  expect((await event(t)).registrationOpen).toBe(false);
});

test("the fee shows when it's on; an event from before the setting shows it once any fee is marked, and keeps it", async () => {
  const t = await setupWithEvent();
  const { as } = await staff(t, "organizer");
  const shows = async () => [(await as.query(api.invTeams.list, {})).teamsPayFee, (await as.query(api.invTeams.get, { number: 9980 }))!.teamsPayFee, (await as.query(api.invEvent.settings, {}))!.teamsPayFee];
  const teamId = await t.run((ctx) => ctx.db.insert("invTeams", { number: 9980, name: "T", status: "accepted", requestedAt: 0, feeReceived: true, formsReceived: false, checkIn: "none" }));
  expect(await shows()).toEqual([false, false, false]);
  await as.mutation(api.invEvent.updateSettings, { teamsPayFee: true });
  expect(await shows()).toEqual([true, true, true]);

  const older = (feeReceived: boolean) => t.run(async (ctx) => {
    await ctx.db.patch("invEvent", (await getEvent(ctx))!._id, { teamsPayFee: undefined });
    await ctx.db.patch("invTeams", teamId, { feeReceived });
  });
  await older(false);
  expect(await shows()).toEqual([false, false, false]);
  await older(true);
  expect(await shows()).toEqual([true, true, true]);
  await as.mutation(api.invTeams.setChecklist, { teamId, feeReceived: false });
  expect(await shows()).toEqual([true, true, true]);
});
