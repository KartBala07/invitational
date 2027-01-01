import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { teamList, tvAnnouncement } from "../../convex/invAnnouncements";
import { MINUTE } from "../../convex/invLib/time";
import { setupWithEvent, staff as signIn, type T } from "./setup";

/** setup.ts can give two people the same event code. Codes don't matter after sign-in, so make them differ. */
async function staff(t: T, ...who: [role: "owner" | "organizer" | "queuer", name?: string]) {
  const person = await signIn(t, ...who);
  await t.run((ctx) => ctx.db.patch("invUsers", person.id, { codeHash: `test-${person.id}` }));
  return person;
}

const START = Date.parse("2027-06-05T17:00:00Z");
// Sign-ins happen an hour earlier: the test backend nudges the clock on when calls share a moment.
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(START - 60 * MINUTE); });
afterEach(() => { vi.useRealTimers(); });
const onTv = (t: T, now = Date.now()) => t.run((ctx) => tvAnnouncement(ctx, now));

test("organizers write, staff read, the public sees only what is for everyone", async () => {
  const t = await setupWithEvent();
  const { as } = await staff(t, "organizer", "Pat Example");
  const queuer = (await staff(t, "queuer")).as;
  vi.setSystemTime(START);
  const post = { text: "Hello", audience: "everyone", urgent: false } as const;
  const id = await as.mutation(api.invAnnouncements.post, post);
  for (const [who, code] of [[t, "NOT_SIGNED_IN"], [queuer, "NOT_ALLOWED"]] as const) {
    await expect(who.mutation(api.invAnnouncements.post, post)).rejects.toThrow(code);
    await expect(who.mutation(api.invAnnouncements.stopTv, { id })).rejects.toThrow(code);
    await expect(who.mutation(api.invAnnouncements.remove, { id })).rejects.toThrow(code);
  }
  await expect(t.query(api.invAnnouncements.list, {})).rejects.toThrow("NOT_SIGNED_IN");
  vi.setSystemTime(START + 1);
  await as.mutation(api.invAnnouncements.post, { ...post, text: "For teams", audience: "teams" });
  vi.setSystemTime(START + 2);
  await as.mutation(api.invAnnouncements.post, { ...post, text: "For staff", audience: "staff", urgent: true });
  expect((await queuer.query(api.invAnnouncements.list, {})).map((a) => a.text)).toEqual(["For staff", "For teams", "Hello"]);
  // Exactly these fields: no names, no ids.
  expect(await t.query(api.invAnnouncements.publicList, {})).toEqual([{ text: "Hello", urgent: false, at: START }]);
  expect(await t.run((ctx) => teamList(ctx))).toEqual([
    { text: "For teams", urgent: false, at: START + 1 }, { text: "Hello", urgent: false, at: START },
  ]);
  for (let i = 0; i < 2; i++) await as.mutation(api.invAnnouncements.remove, { id });
  expect(await t.query(api.invAnnouncements.publicList, {})).toEqual([]);
  expect(await queuer.query(api.invAnnouncements.list, {})).toHaveLength(2);
});

test("the public list holds the latest 10, passing over removed ones", async () => {
  const t = await setupWithEvent();
  const { as } = await staff(t, "organizer");
  for (let i = 0; i < 15; i++) {
    vi.setSystemTime(START + i);
    const id = await as.mutation(api.invAnnouncements.post, { text: `N${i}`, audience: "everyone", urgent: false });
    if (i >= 12) await as.mutation(api.invAnnouncements.remove, { id });
  }
  expect((await t.query(api.invAnnouncements.publicList, {})).map((a) => a.text)).toEqual([11, 10, 9, 8, 7, 6, 5, 4, 3, 2].map((n) => `N${n}`));
});

test("an urgent one shows on the TV for its time and then goes", async () => {
  const t = await setupWithEvent();
  const { as } = await staff(t, "organizer");
  expect(await onTv(t)).toBeNull();
  vi.setSystemTime(START);
  await as.mutation(api.invAnnouncements.post, { text: "Long one", audience: "everyone", urgent: true, tvMinutes: 60 });
  vi.setSystemTime(START + MINUTE);
  await as.mutation(api.invAnnouncements.post, { text: "Short one", audience: "everyone", urgent: true, tvMinutes: 5 });
  vi.setSystemTime(START + 2 * MINUTE);
  await as.mutation(api.invAnnouncements.post, { text: "Not for the TV", audience: "everyone", urgent: true });
  expect(await onTv(t, START + 6 * MINUTE - 1)).toBe("Short one");
  expect(await onTv(t, START + 6 * MINUTE)).toBe("Long one");
  expect(await onTv(t, START + 60 * MINUTE - 1)).toBe("Long one");
  expect(await onTv(t, START + 60 * MINUTE)).toBeNull();
});

test("taking it off the TV or removing it works at once", async () => {
  const t = await setupWithEvent();
  const { as } = await staff(t, "organizer");
  const post = { text: "Move the vans", audience: "everyone", urgent: true, tvMinutes: 30 } as const;
  const first = await as.mutation(api.invAnnouncements.post, post);
  for (let i = 0; i < 2; i++) await as.mutation(api.invAnnouncements.stopTv, { id: first });
  expect(await onTv(t)).toBeNull();
  expect(await t.query(api.invAnnouncements.publicList, {})).toHaveLength(1);
  const second = await as.mutation(api.invAnnouncements.post, post);
  expect(await onTv(t)).toBe("Move the vans");
  await as.mutation(api.invAnnouncements.remove, { id: second });
  expect(await onTv(t)).toBeNull();
});

test("only urgent, for everyone, and short enough can go on the TV", async () => {
  const t = await setupWithEvent();
  const { as } = await staff(t, "organizer");
  const post = { text: "x", audience: "everyone", urgent: true, tvMinutes: 5 } as const;
  for (const change of [{ audience: "teams" }, { audience: "staff" }, { urgent: false }, { text: "x".repeat(141) }, { text: "  " }] as const) {
    await expect(as.mutation(api.invAnnouncements.post, { ...post, ...change })).rejects.toThrow("INVALID");
  }
  await expect(as.mutation(api.invAnnouncements.post, { text: "x".repeat(281), audience: "staff", urgent: false })).rejects.toThrow("INVALID");
});
