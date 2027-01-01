import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { saveContact } from "../../convex/invLib/contacts";
import { newToken } from "../../convex/invLib/tokens";
import { setupWithEvent, staff, type T } from "./setup";

afterEach(() => { vi.useRealTimers(); });
const details = { name: "Lemon Bots", headcount: 20, needs: "A ramp", contactName: "Robin Example", contactEmail: "robin@example.com", contactPhone: "555-0142" };

async function start() {
  const t = await setupWithEvent();
  const org = (await staff(t, "organizer")).as;
  const team = (number: number) => t.run((ctx) => ctx.db.insert("invTeams", {
    number, name: `Team name ${number}`, status: "accepted", requestedAt: 1, notes: "SECRET NOTE", pit: "B4", feeReceived: false, formsReceived: false, checkIn: "none",
  }));
  const teamId = await team(9991);
  const otherId = await team(9992);
  const { token } = await org.mutation(api.invTeamLinks.create, { teamId });
  return { t, org, teamId, otherId, token };
}

test("the team sees exactly its own details, and can change them", async () => {
  const { t, org, teamId, otherId, token } = await start();
  const before = (await t.run((ctx) => ctx.db.get("invTeams", teamId)))!;
  const other = await t.run((ctx) => ctx.db.get("invTeams", otherId));
  expect(await t.query(api.invTeamLinks.view, { token })).toEqual({
    number: 9991, name: "Team name 9991", headcount: null, needs: "", contactName: "", contactEmail: "", contactPhone: "",
  });
  expect(await t.mutation(api.invTeamLinks.save, { token, ...details })).toEqual({ status: "done" });
  expect(await t.query(api.invTeamLinks.view, { token })).toEqual({ number: 9991, ...details });
  expect(await t.run((ctx) => ctx.db.get("invTeams", teamId))).toEqual({ ...before, name: "Lemon Bots", headcount: 20, needs: "A ramp" });
  expect(await t.run((ctx) => ctx.db.get("invTeams", otherId))).toEqual(other);
  await t.mutation(api.invTeamLinks.save, { token, ...details, contactPhone: "555-0199" });
  expect((await org.query(api.invTeams.get, { number: 9991 }))!.contacts).toMatchObject([{ phone: "555-0199" }]);
  const stored = JSON.stringify(await t.run(async (ctx) => [await ctx.db.query("invHistory").collect(), await ctx.db.query("invTeamLinks").collect(), await ctx.db.query("invContacts").collect()]));
  expect(stored).not.toMatch(/Robin|robin|-0142|-0199/);
  expect(stored).not.toContain(token);
});
test("status, fee, forms, pit and notes can't be sent", async () => {
  const { t, token } = await start();
  for (const extra of [{ status: "accepted" }, { feeReceived: true }, { formsReceived: true }, { pit: "A1" }, { notes: "x" }, { number: 9992 }]) {
    await expect(t.mutation(api.invTeamLinks.save, { token, ...details, ...extra })).rejects.toThrow();
  }
});
test("a contact from the public check-in form isn't shown through the link", async () => {
  const { t, org, token } = await start();
  const code = (await org.mutation(api.invCheckIn.newCode, {})).token;
  await t.mutation(api.invCheckIn.submit, { token: code, submitKey: "submit-key-number-1", teamNumber: 9991, headcount: 5, contactName: "Casey Example", contactPhone: "555-0111", needs: "", website: "" });
  await org.mutation(api.invCheckIn.checkInAtDesk, { teamNumber: 9991 });
  expect(await t.query(api.invTeamLinks.view, { token })).toMatchObject({ contactName: "", contactPhone: "" });
});
test("a live link shows announcements for teams, and never the staff ones", async () => {
  const { t, org, token } = await start();
  for (const audience of ["everyone", "teams", "staff"] as const) {
    await org.mutation(api.invAnnouncements.post, { text: `For ${audience}`, audience, urgent: false });
  }
  expect((await t.query(api.invTeamLinks.news, { token })).map((a) => a.text).sort()).toEqual(["For everyone", "For teams"]);
  expect(await t.query(api.invTeamLinks.news, { token: "x".repeat(43) })).toEqual([]);
});
test("the team changes one thing without undoing what staff changed meanwhile", async () => {
  const { t, org, teamId, token } = await start();
  await t.mutation(api.invTeamLinks.save, { token, ...details });
  await org.mutation(api.invTeams.edit, { teamId, headcount: 31, needs: "Peanut allergy" });
  await org.mutation(api.invTeams.setContact, { teamId, contactPhone: "555-0188" });
  expect(await t.mutation(api.invTeamLinks.save, { token, name: "Lime Bots" })).toEqual({ status: "done" });
  expect(await t.query(api.invTeamLinks.view, { token })).toEqual({
    number: 9991, ...details, name: "Lime Bots", headcount: 31, needs: "Peanut allergy", contactPhone: "555-0188",
  });
  await t.mutation(api.invTeamLinks.save, { token, contactEmail: "new@example.com" });
  expect(await t.query(api.invTeamLinks.view, { token })).toMatchObject({ contactName: "Robin Example", contactEmail: "new@example.com", contactPhone: "555-0188" });
});
test("the team can't change or learn a contact that came from the public check-in form", async () => {
  const { t, org, teamId, token } = await start();
  await t.run(async (ctx) => { await saveContact(ctx, { name: "Kim Sample", phone: "555-0111" }, "checkin", teamId); });
  const answer = await t.mutation(api.invTeamLinks.save, { token, contactEmail: "x@example.com" });
  expect(answer.status).toBe("error");
  expect(JSON.stringify(answer)).not.toMatch(/Kim|0111/);
  expect((await org.query(api.invTeams.get, { number: 9991 }))!.contacts).toMatchObject([{ name: "Kim Sample" }]);
});
describe("a link stops", () => {
  const dead = async (t: T, token: string) => {
    expect(await t.query(api.invTeamLinks.view, { token })).toBeNull();
    const answer = await t.mutation(api.invTeamLinks.save, { token, ...details });
    expect(Object.keys(answer).sort()).toEqual(["message", "status"]);
    expect(answer.status).toBe("error");
  };
  test("when a new one is made, and only for that team", async () => {
    const { t, org, teamId, otherId, token } = await start();
    const other = await org.mutation(api.invTeamLinks.create, { teamId: otherId });
    expect(await t.query(api.invTeamLinks.view, { token })).not.toBeNull();
    const next = await org.mutation(api.invTeamLinks.create, { teamId });
    await dead(t, token);
    expect(await t.query(api.invTeamLinks.view, { token: next.token })).not.toBeNull();
    expect(await t.query(api.invTeamLinks.view, { token: other.token })).not.toBeNull();
  });
  test("when it's turned off", async () => {
    const { t, org, teamId, token } = await start();
    expect(Object.keys((await org.query(api.invTeamLinks.status, { teamId }))!).sort()).toEqual(["createdAt", "expiresAt"]);
    await org.mutation(api.invTeamLinks.turnOff, { teamId });
    await dead(t, token);
    expect(await org.query(api.invTeamLinks.status, { teamId })).toBeNull();
  });
  test("when the event ends", async () => {
    const { t, token } = await start();
    const { endsAt } = (await t.run((ctx) => ctx.db.query("invEvent").first()))!;
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(endsAt);
    await dead(t, token);
  });
  test("when it was never real, or is a check-in code", async () => {
    const { t, org } = await start();
    const { token: code } = await org.mutation(api.invCheckIn.newCode, {});
    for (const bad of ["", "x".repeat(5000), newToken(), code]) await dead(t, bad);
  });
});
test("bad input and a missing key are refused and save nothing", async () => {
  const { t, teamId, token } = await start();
  const before = await t.run((ctx) => ctx.db.get("invTeams", teamId));
  for (const change of [{ name: "" }, { headcount: 0 }, { needs: "x".repeat(501) }, { contactName: "" }, { contactEmail: "no" }, { contactEmail: "", contactPhone: "" }]) {
    expect((await t.mutation(api.invTeamLinks.save, { token, ...details, ...change })).status).toBe("error");
  }
  delete process.env.DATA_KEY;
  expect((await t.mutation(api.invTeamLinks.save, { token, ...details })).status).toBe("error");
  expect(await t.run((ctx) => ctx.db.get("invTeams", teamId))).toEqual(before);
  expect(await t.run((ctx) => ctx.db.query("invContacts").collect())).toHaveLength(0);
});
test("one link can't be used to flood", async () => {
  const { t, token } = await start();
  vi.useFakeTimers({ toFake: ["Date"] });
  for (let i = 0; i < 20; i++) expect((await t.mutation(api.invTeamLinks.save, { token, ...details })).status).toBe("done");
  expect((await t.mutation(api.invTeamLinks.save, { token, ...details })).status).toBe("error");
});
test("queuers and signed-out callers are refused by every organizer function", async () => {
  const { t, teamId } = await start();
  const queuer = await staff(t, "queuer");
  const calls = (c: Pick<T, "query" | "mutation">) => [
    () => c.mutation(api.invTeamLinks.create, { teamId }), () => c.mutation(api.invTeamLinks.turnOff, { teamId }), () => c.query(api.invTeamLinks.status, { teamId }),
  ];
  for (const call of calls(queuer.as)) await expect(call()).rejects.toThrow(/NOT_ALLOWED/);
  for (const call of calls(t)) await expect(call()).rejects.toThrow(/NOT_SIGNED_IN/);
});
