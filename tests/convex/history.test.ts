import { expect, test } from "vitest";
import { api } from "../../convex/_generated/api";
import { setupWithEvent, staff } from "./setup";

test("history is for organizers, newest first, at most 200", async () => {
  const t = await setupWithEvent();
  const organizer = await staff(t, "organizer", "Ola"), queuer = await staff(t, "queuer");
  await expect(t.query(api.invHistoryLog.latest, {})).rejects.toThrow(/NOT_SIGNED_IN/);
  await expect(queuer.as.query(api.invHistoryLog.latest, {})).rejects.toThrow(/NOT_ALLOWED/);
  await t.run(async (ctx) => { for (let i = 0; i < 210; i++) await ctx.db.insert("invHistory", { at: i, byLabel: "System", action: `A${i}` }); });
  await organizer.as.mutation(api.invStaff.addWithCode, { name: "Robin" });
  const entries = await organizer.as.query(api.invHistoryLog.latest, {});
  expect(entries).toHaveLength(200);
  expect(entries[0]).toMatchObject({ who: "Ola", what: "Added someone with an event code", subject: "Robin" });
  expect(entries[1]!.what).toBe("A209");
});
