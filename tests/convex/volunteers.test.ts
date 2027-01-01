import { expect, test } from "vitest";
import { api } from "../../convex/_generated/api";
import { setupWithEvent, staff as signIn, type T } from "./setup";

/** setup.ts can give two people the same event code. Codes don't matter after sign-in, so make them differ. */
async function staff(t: T, ...who: [role: "owner" | "organizer" | "queuer", name?: string]) {
  const person = await signIn(t, ...who);
  await t.run((ctx) => ctx.db.patch("invUsers", person.id, { codeHash: `test-${person.id}` }));
  return person;
}

const shift = (title: string, startH: number, endH: number, needed = 2) => ({ title, startMin: startH * 60, endMin: endH * 60, needed });

test("staff can look, only organizers can change or list people", async () => {
  const t = await setupWithEvent();
  const { as } = await staff(t, "organizer");
  const queuer = await staff(t, "queuer", "Pat");
  const shiftId = await as.mutation(api.invVolunteers.add, shift("Parking", 8, 10));
  for (const [who, code] of [[t, "NOT_SIGNED_IN"], [queuer.as, "NOT_ALLOWED"]] as const) {
    for (const call of [
      () => who.query(api.invVolunteers.people, {}),
      () => who.mutation(api.invVolunteers.add, shift("X", 1, 2)),
      () => who.mutation(api.invVolunteers.edit, { shiftId, fields: shift("X", 1, 2) }),
      () => who.mutation(api.invVolunteers.assign, { shiftId, userId: queuer.id, on: true }),
      () => who.mutation(api.invVolunteers.remove, { shiftId }),
    ]) await expect(call()).rejects.toThrow(code);
  }
  await expect(t.query(api.invVolunteers.list, {})).rejects.toThrow("NOT_SIGNED_IN");
  expect(await queuer.as.query(api.invVolunteers.list, {})).toMatchObject({ canEdit: false, shifts: [{ title: "Parking", missing: 2, isMine: false }] });
  const people = await as.query(api.invVolunteers.people, {});
  expect(people).toHaveLength(2);
  for (const p of people) expect(Object.keys(p).sort()).toEqual(["id", "name"]);
});

test("gaps close as people are added; a double tap or a removed person doesn't count", async () => {
  const t = await setupWithEvent();
  const { as } = await staff(t, "organizer");
  const pat = await staff(t, "queuer", "Pat");
  const sam = await staff(t, "queuer", "Sam");
  const shiftId = await as.mutation(api.invVolunteers.add, shift("Parking", 8, 10));
  const put = (userId: typeof pat.id, on = true) => as.mutation(api.invVolunteers.assign, { shiftId, userId, on });
  const see = async () => (await as.query(api.invVolunteers.list, {})).shifts[0]!;
  await Promise.all([put(pat.id), put(pat.id)]);
  expect(await see()).toMatchObject({ missing: 1, people: [{ name: "Pat" }] });
  await put(sam.id);
  expect((await see()).missing).toBe(0);
  expect((await pat.as.query(api.invVolunteers.list, {})).shifts[0]!.isMine).toBe(true);
  await t.run((ctx) => ctx.db.patch("invUsers", pat.id, { active: false, removedAt: 1 }));
  expect(await see()).toMatchObject({ missing: 1, people: [{ name: "Sam" }] });
  expect((await as.query(api.invVolunteers.people, {})).map((p) => p.name)).not.toContain("Pat");
  await put(sam.id, false);
  await expect(put(pat.id, false).then(() => put(pat.id))).rejects.toThrow("no longer on staff");
  expect((await see()).missing).toBe(2);
});

test("warns when someone is on two shifts at once, but not back to back", async () => {
  const t = await setupWithEvent();
  const { as } = await staff(t, "organizer");
  const pat = await staff(t, "queuer", "Pat");
  for (const s of [shift("Early", 8, 10), shift("Middle", 9, 11), shift("Late", 11, 12)]) {
    const shiftId = await as.mutation(api.invVolunteers.add, s);
    await as.mutation(api.invVolunteers.assign, { shiftId, userId: pat.id, on: true });
  }
  expect((await as.query(api.invVolunteers.list, {})).shifts.map((s) => s.overlaps)).toEqual([
    [{ name: "Pat", otherTitle: "Middle" }], [{ name: "Pat", otherTitle: "Early" }], [],
  ]);
});

test("changing and deleting keep people and check the input", async () => {
  const t = await setupWithEvent();
  const { as, id } = await staff(t, "organizer");
  const shiftId = await as.mutation(api.invVolunteers.add, { ...shift("Parking", 8, 10), place: "Lot" });
  await as.mutation(api.invVolunteers.assign, { shiftId, userId: id, on: true });
  await as.mutation(api.invVolunteers.edit, { shiftId, fields: { ...shift("Gate", 9, 10, 1), place: " " } });
  expect((await as.query(api.invVolunteers.list, {})).shifts).toMatchObject([{ title: "Gate", place: null, missing: 0, isMine: true }]);
  for (const bad of [shift(" ", 8, 9), shift("X", 9, 9), shift("X", 10, 9), shift("X", 8, 25), shift("X", 8, 9, 0), shift("X", 8, 9, 51)]) {
    await expect(as.mutation(api.invVolunteers.add, bad)).rejects.toThrow("INVALID");
  }
  for (let i = 0; i < 2; i++) await as.mutation(api.invVolunteers.remove, { shiftId });
  expect((await as.query(api.invVolunteers.list, {})).shifts).toEqual([]);
});

test("two people can change different parts of one shift", async () => {
  const t = await setupWithEvent();
  const { as } = await staff(t, "organizer");
  const shiftId = await as.mutation(api.invVolunteers.add, { ...shift("Parking", 8, 10), place: "Gate" });
  await as.mutation(api.invVolunteers.edit, { shiftId, fields: { needed: 5 } });
  await as.mutation(api.invVolunteers.edit, { shiftId, fields: { endMin: 24 * 60 } });
  expect(await t.run((ctx) => ctx.db.get("invShifts", shiftId))).toMatchObject({ title: "Parking", place: "Gate", startMin: 480, endMin: 1440, needed: 5 });
});
