import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import { HOUR } from "../../convex/invLib/time";
import { newToken } from "../../convex/invLib/tokens";
import { setupWithEvent, staff, type T } from "./setup";

afterEach(() => { vi.useRealTimers(); });

async function addTeam(t: T, number: number, change: Partial<Doc<"invTeams">> = {}) {
  return await t.run((ctx) => ctx.db.insert("invTeams", {
    number, name: `Team name ${number}`, status: "accepted", requestedAt: 1, feeReceived: false, formsReceived: false, checkIn: "none", ...change,
  }));
}
let key = 0;
const form = (token: string, teamNumber: number, change: object = {}) => ({
  token, teamNumber, submitKey: `submit-key-number-${++key}`, headcount: 24, contactName: "Casey Example", contactPhone: "555-0142", needs: "", website: "", ...change,
});
async function start() {
  const t = await setupWithEvent();
  const org = await staff(t, "organizer");
  const { token } = await org.as.mutation(api.invCheckIn.newCode, {});
  return { t, org, token };
}
const rows = (t: T) => t.run((ctx) => ctx.db.query("invCheckIns").collect());
const contacts = (t: T) => t.run((ctx) => ctx.db.query("invContacts").collect());
const team = (t: T, number: number) => t.run(async (ctx) => (await ctx.db.query("invTeams").withIndex("by_number", (q) => q.eq("number", number)).unique())!);
const ARRIVAL = "Go to Event Admin inside the main doors. Pits are first come, first served, so you can choose one there.";
const DONE = { status: "done", arrivalInfo: ARRIVAL };

describe("the code", () => {
  test("a new code turns off the old one, only a hash is stored, and status never shows it", async () => {
    const { t, org, token } = await start();
    expect(await t.query(api.invCheckIn.codeInfo, { token })).toEqual({ valid: true, eventName: "Citrus Invitational" });
    const second = await org.as.mutation(api.invCheckIn.newCode, {});
    expect(await t.query(api.invCheckIn.codeInfo, { token })).toEqual({ valid: false, eventName: "Citrus Invitational" });
    await addTeam(t, 9991);
    expect(await t.mutation(api.invCheckIn.submit, form(token, 9991))).toMatchObject({ status: "error" });
    expect((await t.query(api.invCheckIn.codeInfo, { token: second.token })).valid).toBe(true);
    expect(Object.keys((await org.as.query(api.invCheckIn.codeStatus, {}))!).sort()).toEqual(["createdAt", "expiresAt"]);
    const saved = JSON.stringify(await t.run(async (ctx) => [await ctx.db.query("invCheckInCodes").collect(), await ctx.db.query("invHistory").collect()]));
    expect(saved).not.toContain(token);
    expect(saved).not.toContain(second.token);
  });
  test("turning it off stops it", async () => {
    const { t, org, token } = await start();
    await org.as.mutation(api.invCheckIn.turnOff, {});
    expect((await t.query(api.invCheckIn.codeInfo, { token })).valid).toBe(false);
    expect(await org.as.query(api.invCheckIn.codeStatus, {})).toBeNull();
  });
  test("works until 6 hours after the event, then stops", async () => {
    const { t, token } = await start();
    await addTeam(t, 9991);
    const endsAt = (await t.run((ctx) => ctx.db.query("invEvent").first()))!.endsAt;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(endsAt + 6 * HOUR - 1000);
    expect((await t.query(api.invCheckIn.codeInfo, { token })).valid).toBe(true);
    vi.setSystemTime(endsAt + 6 * HOUR);
    expect((await t.query(api.invCheckIn.codeInfo, { token })).valid).toBe(false);
    expect((await t.mutation(api.invCheckIn.submit, form(token, 9991))).status).toBe("error");
  });
  test.each(["", "x", "x".repeat(5000), newToken()])("a made-up code is refused without throwing (%#)", async (bad) => {
    const { t } = await start();
    expect((await t.query(api.invCheckIn.codeInfo, { token: bad })).valid).toBe(false);
    const answer = await t.mutation(api.invCheckIn.submit, form(bad, 9991));
    expect(Object.keys(answer).sort()).toEqual(["message", "status"]);
    expect(await rows(t)).toHaveLength(0);
  });
});

describe("checking in from a phone", () => {
  test("an accepted team waits for staff; the contact is stored encrypted", async () => {
    const { t, token } = await start();
    await addTeam(t, 9991, { headcount: 10 });
    expect(await t.mutation(api.invCheckIn.submit, form(token, 9991, { needs: "A ramp" }))).toEqual(DONE);
    expect(await team(t, 9991)).toMatchObject({ checkIn: "phone", headcount: 10 });
    expect(await rows(t)).toMatchObject([{ status: "waiting", teamNumber: 9991, headcount: 24, needs: "A ramp" }]);
    const everything = JSON.stringify(await t.run(async (ctx) => [
      await ctx.db.query("invContacts").collect(), await ctx.db.query("invCheckIns").collect(), await ctx.db.query("invHistory").collect(), await ctx.db.query("invTeams").collect(),
    ]));
    expect(everything).not.toMatch(/Casey|555-0142/);
  });
  test("the same submit key twice is one check-in with the same answer", async () => {
    const { t, token } = await start();
    await addTeam(t, 9991);
    const sent = form(token, 9991);
    expect(await t.mutation(api.invCheckIn.submit, sent)).toEqual(DONE);
    expect(await t.mutation(api.invCheckIn.submit, sent)).toEqual(DONE);
    expect(await rows(t)).toHaveLength(1);
    expect(await contacts(t)).toHaveLength(1);
  });
  test("two phones at the same moment make one check-in", async () => {
    const { t, token } = await start();
    await addTeam(t, 9991);
    const answers = await Promise.all([1, 2].map(() => t.mutation(api.invCheckIn.submit, form(token, 9991))));
    expect(answers.map((a) => a.status).sort()).toEqual(["already", "done"]);
    expect(await rows(t)).toHaveLength(1);
  });
  test.each(["phone", "confirmed"] as const)("already %s: says only that, and changes nothing", async (checkIn) => {
    const { t, token } = await start();
    await addTeam(t, 9991, { checkIn, headcount: 12, needs: "Quiet pit" });
    const before = await team(t, 9991);
    expect(await t.mutation(api.invCheckIn.submit, form(token, 9991))).toEqual({ status: "already" });
    expect(await team(t, 9991)).toEqual(before);
    expect(await rows(t)).toHaveLength(0);
    expect(await contacts(t)).toHaveLength(0);
  });
  test.each([["unknown", null], ["requested", "requested"], ["waitlisted", "waitlisted"], ["withdrawn", "withdrawn"]] as const)(
    "%s team: same answers as a known one on every try, and no team is made", async (_, status) => {
      const { t, token } = await start();
      if (status) await addTeam(t, 9995, { status });
      expect(await t.mutation(api.invCheckIn.submit, form(token, 9995))).toEqual(DONE);
      // A known team says "already" the second time. If this didn't, the form would reveal who is registered.
      expect(await t.mutation(api.invCheckIn.submit, form(token, 9995))).toEqual({ status: "already" });
      expect(await rows(t)).toMatchObject([{ status: "needsLook", teamNumber: 9995 }]);
      const teams = await t.run((ctx) => ctx.db.query("invTeams").collect());
      expect(teams).toHaveLength(status ? 1 : 0);
      expect(teams.every((x) => x.checkIn === "none")).toBe(true);
    });
  test("the trap looks like success and saves nothing", async () => {
    const { t, token } = await start();
    await addTeam(t, 9991);
    expect(await t.mutation(api.invCheckIn.submit, form(token, 9991, { website: "http://example.com" }))).toEqual(DONE);
    expect(await rows(t)).toHaveLength(0);
    expect(await contacts(t)).toHaveLength(0);
    expect((await team(t, 9991)).checkIn).toBe("none");
  });
  test.each([
    { teamNumber: 0 }, { teamNumber: NaN }, { teamNumber: 9991.5 }, { headcount: 0 }, { headcount: -3 }, { headcount: 100000 }, { contactName: " " },
    { contactPhone: "" }, { contactPhone: "call me" }, { needs: "x".repeat(501) }, { submitKey: "" }, { contactName: "x".repeat(9000) },
  ])("bad input is refused and saves nothing (%j)", async (change) => {
    const { t, token } = await start();
    await addTeam(t, 9991);
    expect((await t.mutation(api.invCheckIn.submit, form(token, 9991, change))).status).toBe("error");
    expect(await rows(t)).toHaveLength(0);
    expect(await contacts(t)).toHaveLength(0);
  });
  test("without the encryption key it says so and saves nothing", async () => {
    const { t, token } = await start();
    await addTeam(t, 9991);
    delete process.env.DATA_KEY;
    expect(await t.mutation(api.invCheckIn.submit, form(token, 9991))).toMatchObject({ status: "error" });
    expect(await rows(t)).toHaveLength(0);
    expect(await contacts(t)).toHaveLength(0);
    expect((await team(t, 9991)).checkIn).toBe("none");
  });
});

describe("limits", () => {
  test("one team number stops after 5 tries; other teams still get in", async () => {
    const { t, token } = await start();
    await addTeam(t, 9991);
    await addTeam(t, 9992);
    for (let i = 0; i < 5; i++) expect((await t.mutation(api.invCheckIn.submit, form(token, 9991))).status).not.toBe("error");
    expect((await t.mutation(api.invCheckIn.submit, form(token, 9991))).status).toBe("error");
    expect((await t.mutation(api.invCheckIn.submit, form(token, 9992))).status).toBe("done");
  });
  test("one code stops a flood of made-up numbers", async () => {
    const { t, token } = await start();
    vi.useFakeTimers({ toFake: ["Date"] });
    for (let n = 1; n <= 60; n++) expect((await t.mutation(api.invCheckIn.submit, form(token, n))).status).toBe("done");
    expect((await t.mutation(api.invCheckIn.submit, form(token, 61))).status).toBe("error");
    expect(await rows(t)).toHaveLength(60);
  });
  test("bad codes are counted overall, and a good one still works after", async () => {
    const { t, token } = await start();
    await addTeam(t, 9991);
    vi.useFakeTimers({ toFake: ["Date"] });
    const say = async () => await t.mutation(api.invCheckIn.submit, form("nope", 9991));
    const first = await say();
    for (let i = 0; i < 119; i++) await say();
    expect(await say()).not.toEqual(first);
    expect((await t.mutation(api.invCheckIn.submit, form(token, 9991))).status).toBe("done");
  });
});

describe("staff", () => {
  test("lists hold no contacts for anyone; only an organizer can ask for one", async () => {
    const { t, org, token } = await start();
    const queuer = await staff(t, "queuer");
    await addTeam(t, 9991);
    await t.mutation(api.invCheckIn.submit, form(token, 9991));
    await t.mutation(api.invCheckIn.submit, form(token, 9999));
    const waiting = await queuer.as.query(api.invCheckIn.waiting, {});
    const look = await queuer.as.query(api.invCheckIn.needsLook, {});
    const keys = ["headcount", "id", "needs", "pit", "submittedAt", "teamName", "teamNumber", "teamStatus"];
    for (const list of [waiting, look]) { expect(list).toHaveLength(1); expect(Object.keys(list[0]!).sort()).toEqual(keys); }
    expect(JSON.stringify([waiting, look])).not.toMatch(/Casey|-0142/);
    const args = { checkInId: waiting[0]!.id };
    expect(await org.as.query(api.invCheckIn.checkInContact, args)).toEqual({ name: "Casey Example", phone: "555-0142", readable: true });
    await expect(queuer.as.query(api.invCheckIn.checkInContact, args)).rejects.toThrow(/NOT_ALLOWED/);
  });
  test("one tap confirms, copies details, and uses the contact if the team has none", async () => {
    const { t, org, token } = await start();
    const queuer = await staff(t, "queuer");
    await addTeam(t, 9991, { headcount: 10, needs: "Old need" });
    await t.mutation(api.invCheckIn.submit, form(token, 9991, { needs: "A ramp" }));
    const [row] = await rows(t);
    await Promise.all([1, 2].map(() => queuer.as.mutation(api.invCheckIn.confirm, { checkInId: row!._id })));
    expect(await team(t, 9991)).toMatchObject({ checkIn: "confirmed", headcount: 24, needs: "A ramp" });
    expect((await org.as.query(api.invTeams.get, { number: 9991 }))!.contacts).toMatchObject([{ name: "Casey Example", phone: "555-0142", fromCheckIn: true }]);
    expect(await queuer.as.query(api.invCheckIn.waiting, {})).toEqual([]);
  });
  test("an existing contact stays first, an empty needs box erases nothing", async () => {
    const { t, org, token } = await start();
    const teamId = await addTeam(t, 9991, { needs: "Old need" });
    await org.as.mutation(api.invTeams.setContact, { teamId, contactName: "Robin Example", contactEmail: "robin@example.com", contactPhone: "" });
    await t.mutation(api.invCheckIn.submit, form(token, 9991));
    await org.as.mutation(api.invCheckIn.confirm, { checkInId: (await rows(t))[0]!._id });
    const detail = (await org.as.query(api.invTeams.get, { number: 9991 }))!;
    expect(detail.needs).toBe("Old need");
    expect(detail.contacts.map((c) => [c.name, c.fromCheckIn])).toEqual([["Robin Example", false], ["Casey Example", true]]);
  });
  test("dismissing deletes the contact and lets the team try again", async () => {
    const { t, org, token } = await start();
    await addTeam(t, 9991);
    await t.mutation(api.invCheckIn.submit, form(token, 9991));
    const checkInId = (await rows(t))[0]!._id;
    await org.as.mutation(api.invCheckIn.dismiss, { checkInId });
    expect(await contacts(t)).toHaveLength(0);
    expect((await team(t, 9991)).checkIn).toBe("none");
    await expect(org.as.mutation(api.invCheckIn.confirm, { checkInId })).rejects.toThrow(/CONFLICT/);
    expect(await t.mutation(api.invCheckIn.submit, form(token, 9991))).toEqual(DONE);
  });
  test("a wrong number is matched to the right team, then confirmed as usual", async () => {
    const { t, org, token } = await start();
    await addTeam(t, 9991);
    await addTeam(t, 9992, { checkIn: "confirmed" });
    await addTeam(t, 9993, { status: "requested" });
    await t.mutation(api.invCheckIn.submit, form(token, 9919));
    const checkInId = (await rows(t))[0]!._id;
    await expect(org.as.mutation(api.invCheckIn.confirm, { checkInId })).rejects.toThrow(/CONFLICT/);
    for (const teamNumber of [9992, 9993, 9990]) await expect(org.as.mutation(api.invCheckIn.attachToTeam, { checkInId, teamNumber })).rejects.toThrow();
    await org.as.mutation(api.invCheckIn.attachToTeam, { checkInId, teamNumber: 9991 });
    expect((await team(t, 9991)).checkIn).toBe("phone");
    await org.as.mutation(api.invCheckIn.confirm, { checkInId });
    expect(await team(t, 9991)).toMatchObject({ checkIn: "confirmed", headcount: 24 });
  });
  test("checking in at the desk uses the phone's details if there are any; undo clears it", async () => {
    const { t, org, token } = await start();
    const queuer = await staff(t, "queuer");
    await addTeam(t, 9991);
    await addTeam(t, 9992);
    await t.mutation(api.invCheckIn.submit, form(token, 9991));
    for (const teamNumber of [9991, 9992]) await queuer.as.mutation(api.invCheckIn.checkInAtDesk, { teamNumber });
    expect(await team(t, 9991)).toMatchObject({ checkIn: "confirmed", headcount: 24 });
    expect(await team(t, 9992)).toMatchObject({ checkIn: "confirmed" });
    await org.as.mutation(api.invCheckIn.undoCheckIn, { teamNumber: 9991 });
    const undone = await team(t, 9991);
    expect([undone.checkIn, undone.checkedInAt]).toEqual(["none", undefined]);
    expect((await t.mutation(api.invCheckIn.submit, form(token, 9991))).status).toBe("done");
  });
  test("a team that isn't accepted can't be checked in by staff", async () => {
    const { t, org } = await start();
    await addTeam(t, 9995, { status: "waitlisted" });
    await expect(org.as.mutation(api.invCheckIn.checkInAtDesk, { teamNumber: 9995 })).rejects.toThrow(/NOT_READY/);
  });
});

test("queuers and signed-out callers are refused by every organizer function; signed-out by staff ones too", async () => {
  const { t, token } = await start();
  const queuer = await staff(t, "queuer");
  await addTeam(t, 9991);
  await t.mutation(api.invCheckIn.submit, form(token, 9991));
  const checkInId = (await rows(t))[0]!._id;
  const organizerOnly = (c: Pick<T, "query" | "mutation">) => [
    () => c.mutation(api.invCheckIn.newCode, {}), () => c.mutation(api.invCheckIn.turnOff, {}), () => c.query(api.invCheckIn.codeStatus, {}),
    () => c.query(api.invCheckIn.checkInContact, { checkInId }), () => c.mutation(api.invCheckIn.dismiss, { checkInId }),
    () => c.mutation(api.invCheckIn.attachToTeam, { checkInId, teamNumber: 9991 }), () => c.mutation(api.invCheckIn.undoCheckIn, { teamNumber: 9991 }),
  ];
  const anyStaff = (c: Pick<T, "query" | "mutation">) => [
    () => c.query(api.invCheckIn.waiting, {}), () => c.query(api.invCheckIn.needsLook, {}),
    () => c.mutation(api.invCheckIn.confirm, { checkInId }), () => c.mutation(api.invCheckIn.checkInAtDesk, { teamNumber: 9991 }),
    () => c.mutation(api.invCheckIn.checkOut, { teamNumber: 9991 }), () => c.mutation(api.invCheckIn.undoCheckOut, { teamNumber: 9991 }),
  ];
  for (const call of organizerOnly(queuer.as)) await expect(call()).rejects.toThrow(/NOT_ALLOWED/);
  for (const call of [...organizerOnly(t), ...anyStaff(t)]) await expect(call()).rejects.toThrow(/NOT_SIGNED_IN/);
});
