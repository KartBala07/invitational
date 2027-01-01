import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { setup, setupWithEvent, staff, type T } from "./setup";

afterEach(() => { vi.useRealTimers(); });
const form = {
  teamNumber: 9991, teamName: "Lemon Bots", contactName: "Robin Example", contactEmail: "robin@example.com", contactPhone: "555-0142",
  headcount: 20, needs: "A ramp", website: "",
};
const register = (t: T, change: object = {}) => t.mutation(api.invRegistration.register, { ...form, ...change });
const saved = (t: T) => t.run(async (ctx) => ({
  teams: await ctx.db.query("invTeams").collect(), contacts: await ctx.db.query("invContacts").collect(), history: await ctx.db.query("invHistory").collect(),
}));

test("a new team is Requested, its contact is encrypted, and history holds no details", async () => {
  const t = await setupWithEvent();
  expect(await register(t)).toEqual({ status: "done" });
  const all = await saved(t);
  expect(all.teams).toMatchObject([{ number: 9991, name: "Lemon Bots", status: "requested", headcount: 20, needs: "A ramp" }]);
  expect(all.contacts).toHaveLength(1);
  expect(all.history).toMatchObject([{ action: "Registered", subject: "Team 9991", byLabel: "Public form" }]);
  expect(JSON.stringify(all)).not.toMatch(/Robin|robin|-0142/);
  const org = await staff(t, "organizer");
  expect((await org.as.query(api.invTeams.get, { number: 9991 }))!.contacts).toMatchObject([{ name: "Robin Example", email: "robin@example.com", phone: "555-0142" }]);
});
test("a number that's already there gets the same answer, changes nothing, and is noted for staff", async () => {
  const t = await setupWithEvent();
  const first = await register(t);
  const before = await saved(t);
  expect(await register(t, { teamName: "Someone Else", contactName: "Alex Example", headcount: 99 })).toEqual(first);
  const after = await saved(t);
  expect([after.teams, after.contacts]).toEqual([before.teams, before.contacts]);
  expect(after.history.at(-1)).toMatchObject({ action: "Repeat registration", subject: "Team 9991" });
  expect(JSON.stringify(after.history)).not.toMatch(/Someone|Alex/);
});
test("two at the same moment for one number make one team", async () => {
  const t = await setupWithEvent();
  await Promise.all([register(t), register(t)]);
  expect((await saved(t)).teams).toHaveLength(1);
});
test("closed registration, a finished event and no event all say it's closed", async () => {
  const closed = { status: "error", message: "Registration is closed." };
  expect(await register(setup())).toEqual(closed);
  const t = await setupWithEvent();
  const event = (await t.run((ctx) => ctx.db.query("invEvent").first()))!;
  await t.run(async (ctx) => { await ctx.db.patch("invEvent", event._id, { registrationOpen: false }); });
  expect(await register(t)).toEqual(closed);
  await t.run(async (ctx) => { await ctx.db.patch("invEvent", event._id, { registrationOpen: true }); });
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(event.endsAt);
  expect(await register(t)).toEqual(closed);
  expect((await saved(t)).teams).toHaveLength(0);
});
test("the trap looks like success and saves nothing", async () => {
  const t = await setupWithEvent();
  expect(await register(t, { website: "x" })).toEqual({ status: "done" });
  expect(await saved(t)).toEqual({ teams: [], contacts: [], history: [] });
});
test("without the encryption key it says so and saves nothing", async () => {
  const t = await setupWithEvent();
  delete process.env.DATA_KEY;
  const answer = await register(t);
  expect(Object.keys(answer).sort()).toEqual(["message", "status"]);
  expect(answer.status).toBe("error");
  expect(await saved(t)).toEqual({ teams: [], contacts: [], history: [] });
});
test.each([
  { teamNumber: -1 }, { teamNumber: NaN }, { teamName: " " }, { teamName: "x".repeat(81) }, { contactName: "" }, { contactEmail: "nope" }, { contactEmail: "" },
  { contactPhone: "" }, { headcount: 0 }, { headcount: 1e9 }, { needs: "x".repeat(501) },
])("bad input is refused and saves nothing (%j)", async (change) => {
  const t = await setupWithEvent();
  expect((await register(t, change)).status).toBe("error");
  expect((await saved(t)).teams).toHaveLength(0);
});
describe("limits", () => {
  test("3 tries an hour for one team number, known or not", async () => {
    const t = await setupWithEvent();
    for (let i = 0; i < 3; i++) expect((await register(t)).status).toBe("done");
    expect((await register(t)).status).toBe("error");
    expect((await register(t, { teamNumber: 9992 })).status).toBe("done");
  });
  test("40 in a burst overall", async () => {
    const t = await setupWithEvent();
    vi.useFakeTimers({ toFake: ["Date"] });
    for (let n = 1; n <= 40; n++) expect((await register(t, { teamNumber: n })).status).toBe("done");
    expect((await register(t, { teamNumber: 41 })).status).toBe("error");
  });
});
