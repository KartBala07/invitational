import { expect, test } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { setupWithEvent, staff as signIn, type T } from "./setup";

/** setup.ts can give two people the same event code. Codes don't matter after sign-in, so make them differ. */
async function staff(t: T, ...who: [role: "owner" | "organizer" | "queuer", name?: string]) {
  const person = await signIn(t, ...who);
  await t.run((ctx) => ctx.db.patch("invUsers", person.id, { codeHash: `test-${person.id}` }));
  return person;
}

test("signed-out people can't see or change issues; every staff role can", async () => {
  const t = await setupWithEvent();
  const issueId = await (await staff(t, "organizer")).as.mutation(api.invIssues.report, { title: "Tape is loose", urgent: false });
  for (const call of [
    () => t.query(api.invIssues.list, {}), () => t.query(api.invIssues.history, { issueId }),
    () => t.mutation(api.invIssues.report, { title: "X", urgent: false }), () => t.mutation(api.invIssues.take, { issueId }),
    () => t.mutation(api.invIssues.fix, { issueId }), () => t.mutation(api.invIssues.reopen, { issueId }),
  ]) await expect(call()).rejects.toThrow("NOT_SIGNED_IN");
  for (const role of ["queuer", "organizer", "owner"] as const) {
    const { as } = await staff(t, role);
    const id = await as.mutation(api.invIssues.report, { title: `From ${role}`, urgent: true });
    await as.mutation(api.invIssues.take, { issueId: id });
    await as.mutation(api.invIssues.fix, { issueId: id });
    await as.mutation(api.invIssues.reopen, { issueId: id });
    expect(await as.query(api.invIssues.history, { issueId: id })).toHaveLength(4);
  }
});

test("open, someone's on it, fixed, reopened, with who did it", async () => {
  const t = await setupWithEvent();
  const pat = await staff(t, "queuer", "Pat");
  const sam = await staff(t, "queuer", "Sam");
  const issueId = await pat.as.mutation(api.invIssues.report, { title: " Tape\nis loose ", details: " ", place: "Field", urgent: true });
  expect((await sam.as.query(api.invIssues.list, {})).open).toMatchObject([{ title: "Tape is loose", details: null, place: "Field", status: "open", reportedBy: "Pat", owner: null }]);

  await Promise.all([1, 2].map(() => sam.as.mutation(api.invIssues.take, { issueId })));
  await expect(pat.as.mutation(api.invIssues.take, { issueId })).rejects.toThrow("Sam is already on it");
  await pat.as.mutation(api.invIssues.take, { issueId, takeOver: true });
  expect((await pat.as.query(api.invIssues.list, {})).open[0]).toMatchObject({ status: "working", owner: "Pat", isMine: true });
  for (const who of [sam, pat]) await who.as.mutation(api.invIssues.fix, { issueId });
  const after = await pat.as.query(api.invIssues.list, {});
  expect([after.open.length, after.fixed.length]).toEqual([0, 1]);
  await expect(pat.as.mutation(api.invIssues.take, { issueId })).rejects.toThrow("already fixed");
  await pat.as.mutation(api.invIssues.reopen, { issueId });
  expect((await pat.as.query(api.invIssues.list, {})).open[0]).toMatchObject({ status: "open", owner: null });
  expect((await pat.as.query(api.invIssues.history, { issueId })).map((e) => `${e.by}: ${e.change}`)).toEqual([
    "Pat: Reported it as urgent", "Sam: Took it", "Pat: Took over", "Sam: Marked it fixed", "Pat: Reopened it",
  ]);
});

test("urgent ones come first, and only the latest 50 fixed show", async () => {
  const t = await setupWithEvent();
  const { as, id: userId } = await staff(t, "queuer");
  await as.mutation(api.invIssues.report, { title: "Small", urgent: false });
  await as.mutation(api.invIssues.report, { title: "Big", urgent: true });
  await t.run(async (ctx) => {
    for (let i = 0; i < 60; i++) {
      // The oldest report was fixed last.
      await ctx.db.insert("invIssues", { title: `F${i}`, urgent: false, status: "fixed", reportedBy: userId, createdAt: i, updatedAt: i === 0 ? 1000 : i });
    }
  });
  const { open, fixed } = await as.query(api.invIssues.list, {});
  expect(open.map((i) => i.title)).toEqual(["Big", "Small"]);
  expect(fixed).toHaveLength(50);
  expect(fixed[0]!.title).toBe("F0");
});

test("refuses an empty or very long title, keeps what was typed out of the log, and says when an issue is gone", async () => {
  const t = await setupWithEvent();
  const { as } = await staff(t, "queuer");
  for (const title of ["  ", "x".repeat(121)]) await expect(as.mutation(api.invIssues.report, { title, urgent: false })).rejects.toThrow("INVALID");
  const issueId: Id<"invIssues"> = await as.mutation(api.invIssues.report, { title: "Call 555-0100", urgent: false });
  expect(JSON.stringify(await t.run((ctx) => ctx.db.query("invHistory").collect()))).not.toContain("555-0100");
  await t.run((ctx) => ctx.db.delete("invIssues", issueId));
  await expect(as.mutation(api.invIssues.fix, { issueId })).rejects.toThrow("NOT_FOUND");
});
