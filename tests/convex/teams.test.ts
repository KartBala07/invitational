import { describe, expect, test } from "vitest";
import { api } from "../../convex/_generated/api";
import type { Doc } from "../../convex/_generated/dataModel";
import { setupWithEvent, staff, type T } from "./setup";

async function addTeam(t: T, number: number, change: Partial<Doc<"invTeams">> = {}) {
  return await t.run((ctx) => ctx.db.insert("invTeams", {
    number, name: `Team name ${number}`, status: "accepted", requestedAt: 1, feeReceived: false, formsReceived: false, checkIn: "none", ...change,
  }));
}
async function start(teamCap = 36) {
  const t = await setupWithEvent();
  await t.run(async (ctx) => { await ctx.db.patch("invEvent", (await ctx.db.query("invEvent").first())!._id, { teamCap }); });
  return { t, org: (await staff(t, "organizer")).as, queuer: (await staff(t, "queuer")).as };
}
const teams = (t: T) => t.run((ctx) => ctx.db.query("invTeams").collect());
const accepted = async (t: T) => (await teams(t)).filter((x) => x.status === "accepted").length;
const history = async (t: T) => JSON.stringify(await t.run((ctx) => ctx.db.query("invHistory").collect()));
const go = { evenIfInMatches: false };
const contact = { contactName: "Robin Example", contactEmail: "robin@example.com", contactPhone: "+1 555-0142" };
const noContact = { contactName: "", contactEmail: "", contactPhone: "" };

describe("the team cap", () => {
  test("accepting past it is refused, and a place opens when a team withdraws", async () => {
    const { t, org } = await start(1);
    const first = await addTeam(t, 9991);
    const teamId = await addTeam(t, 9992, { status: "requested" });
    await expect(org.mutation(api.invTeams.setStatus, { teamId, status: "accepted", ...go })).rejects.toThrow(/cap of 1/);
    await org.mutation(api.invTeams.setStatus, { teamId: first, status: "withdrawn", ...go });
    expect(await org.mutation(api.invTeams.setStatus, { teamId, status: "accepted", ...go })).toEqual({ status: "done" });
  });
  test("two accepts at the same moment for the last place: one wins", async () => {
    const { t, org } = await start(2);
    await addTeam(t, 9991);
    const ids = [await addTeam(t, 9992, { status: "requested" }), await addTeam(t, 9993, { status: "waitlisted" })];
    const results = await Promise.allSettled(ids.map((teamId) => org.mutation(api.invTeams.setStatus, { teamId, status: "accepted", ...go })));
    expect(results.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await accepted(t)).toBe(2);
  });
  test("adding by hand obeys it", async () => {
    const { t, org } = await start(1);
    await addTeam(t, 9991);
    await expect(org.mutation(api.invTeams.add, { number: 9992, name: "B", status: "accepted", headcount: null, ...noContact })).rejects.toThrow(/cap/);
    await org.mutation(api.invTeams.add, { number: 9992, name: "B", status: "waitlisted", headcount: null, ...noContact });
  });
  test("an import obeys it, all or nothing, counting teams that leave in the same file", async () => {
    const { t, org } = await start(2);
    await addTeam(t, 9991);
    const over = "Team number,Team name,Status\n9992,B,accepted\n9993,C,accepted";
    const preview = await org.query(api.invTeams.importPreview, { csv: over });
    expect(preview.problems).toMatchObject([{ line: 3 }]);
    await expect(org.mutation(api.invTeams.importTeams, { csv: over, check: preview.check })).rejects.toThrow(/Line 3.*cap/);
    expect(await teams(t)).toHaveLength(1);
    const swap = `${over}\n9991,,withdrawn`;
    const { problems, check } = await org.query(api.invTeams.importPreview, { csv: swap });
    expect(problems).toEqual([]);
    await org.mutation(api.invTeams.importTeams, { csv: swap, check });
    expect(await accepted(t)).toBe(2);
  });
});

describe("leaving when in a match", () => {
  async function withMatches(queue: { onField?: number; queuing?: number; finished?: boolean }) {
    const s = await start();
    const teamId = await addTeam(s.t, 9991);
    await s.t.run(async (ctx) => {
      for (const order of [1, 2, 3]) {
        await ctx.db.insert("invMatches", { order, label: `M${order}`, red: [9991, 9992, 9993], blue: [9994, 9995, 9996], here: [], skipped: false });
      }
      await ctx.db.insert("invQueue", { key: "queue", version: 1, finished: false, updatedAt: 1, ...queue });
    });
    return { ...s, teamId };
  }
  test.each(["withdrawn", "waitlisted", "requested"] as const)("%s warns first, then goes ahead when told to", async (status) => {
    const { t, org, teamId } = await withMatches({ onField: 2, queuing: 3 });
    expect(await org.mutation(api.invTeams.setStatus, { teamId, status, ...go })).toEqual({ status: "inMatches", matches: ["M2", "M3"] });
    expect(await accepted(t)).toBe(1);
    expect(await org.mutation(api.invTeams.setStatus, { teamId, status, evenIfInMatches: true })).toEqual({ status: "done" });
    expect(await accepted(t)).toBe(0);
  });
  test("no warning once the matches are over", async () => {
    const { org, teamId } = await withMatches({ finished: true });
    expect(await org.mutation(api.invTeams.setStatus, { teamId, status: "withdrawn", ...go })).toEqual({ status: "done" });
  });
  test("an import says so in the preview", async () => {
    const { org } = await withMatches({ onField: 3 });
    const { rows } = await org.query(api.invTeams.importPreview, { csv: "Number,Status\n9991,withdrawn" });
    expect(rows[0]!.changes).toEqual(["Status: Accepted → Withdrawn", "Still in matches that haven't been played: M3"]);
  });
});

describe("details", () => {
  test("add, edit only what was sent, checklist, and contact; history holds no contact details", async () => {
    const { t, org } = await start();
    await org.mutation(api.invTeams.add, { number: 9991, name: " Lemon  Bots ", status: "accepted", headcount: 20, ...contact });
    await expect(org.mutation(api.invTeams.add, { number: 9991, name: "X", status: "requested", headcount: null, ...noContact })).rejects.toThrow(/already/);
    const teamId = (await teams(t))[0]!._id;
    await org.mutation(api.invTeams.edit, { teamId, notes: "Call first" });
    await org.mutation(api.invTeams.edit, { teamId, headcount: null, needs: "A ramp" });
    await org.mutation(api.invTeams.setChecklist, { teamId, feeReceived: true });
    await org.mutation(api.invTeams.setChecklist, { teamId, formsReceived: true, pit: "B4" });
    await org.mutation(api.invTeams.setContact, { teamId, ...contact, contactEmail: "" });
    expect(await org.query(api.invTeams.get, { number: 9991 })).toMatchObject({
      name: "Lemon Bots", headcount: null, needs: "A ramp", notes: "Call first", feeReceived: true, formsReceived: true, pit: "B4",
      contacts: [{ name: "Robin Example", email: null, phone: "+1 555-0142", fromCheckIn: false }],
    });
    expect(await history(t)).not.toMatch(/Robin|robin|-0142/);
    expect(JSON.stringify(await t.run((ctx) => ctx.db.query("invContacts").collect()))).not.toMatch(/Robin|robin|-0142/);
  });
  test.each([{ number: 0 }, { name: "" }, { headcount: 0 }, { contactName: "Only a name" }, { contactEmail: "a@example.com" }])("bad input is refused (%j)", async (change) => {
    const { t, org } = await start();
    await expect(org.mutation(api.invTeams.add, { number: 9991, name: "A", status: "requested", headcount: null, ...noContact, ...change })).rejects.toThrow(/INVALID/);
    expect(await teams(t)).toHaveLength(0);
  });
  test("without the encryption key a contact isn't saved, and neither is the team", async () => {
    const { t, org } = await start();
    delete process.env.DATA_KEY;
    await expect(org.mutation(api.invTeams.add, { number: 9991, name: "A", status: "requested", headcount: null, ...contact })).rejects.toThrow(/NOT_READY/);
    expect(await teams(t)).toHaveLength(0);
  });
  test("a contact saved with a lost key doesn't break the page", async () => {
    const { t, org } = await start();
    const teamId = await addTeam(t, 9991);
    await org.mutation(api.invTeams.setContact, { teamId, ...contact });
    process.env.DATA_KEY = `9:${btoa("n".repeat(32))}`;
    expect((await org.query(api.invTeams.get, { number: 9991 }))!.contacts).toMatchObject([{ readable: false, name: null }]);
    expect((await org.query(api.invTeams.importPreview, { csv: "Number,Phone\n9991,555-0199" })).problems).toHaveLength(1);
  });
  test("an organizer can delete one contact", async () => {
    const { t, org } = await start();
    const teamId = await addTeam(t, 9991);
    await org.mutation(api.invTeams.setContact, { teamId, ...contact });
    await org.mutation(api.invTeams.deleteContact, { contactId: (await org.query(api.invTeams.get, { number: 9991 }))!.contacts[0]!.id });
    expect(await t.run((ctx) => ctx.db.query("invContacts").collect())).toHaveLength(0);
  });
});

describe("CSV", () => {
  test("an export neutralizes formulas, and importing it straight back changes nothing", async () => {
    const { t, org } = await start();
    const teamId = await addTeam(t, 9991, { name: "=HYPERLINK(1)", notes: 'said "hi",\nleft', needs: "-none", pit: "@1", headcount: 12 });
    await org.mutation(api.invTeams.setContact, { teamId, ...contact });
    const { csv, count, more } = await org.mutation(api.invTeams.exportCsv, {});
    expect([count, more]).toEqual([1, false]);
    expect(csv.startsWith("\ufeff")).toBe(true);
    for (const cell of ["\"'=HYPERLINK(1)\"", "\"'+1 555-0142\"", "\"'-none\"", "\"'@1\"", '"said ""hi"",\nleft"']) expect(csv).toContain(cell);
    const { rows, problems } = await org.query(api.invTeams.importPreview, { csv });
    expect(problems).toEqual([]);
    expect(rows).toMatchObject([{ kind: "same", changes: [] }]);
    expect(await history(t)).toContain("Exported 1 teams with their contacts");
    expect(await history(t)).not.toMatch(/Robin|-0142/);
  });
  test("the preview shows every addition and change and saves nothing; import then does exactly that", async () => {
    const { t, org } = await start();
    const teamId = await addTeam(t, 9991, { notes: "Keep me", pit: "A1" });
    await org.mutation(api.invTeams.setContact, { teamId, ...contact });
    const csv = "Team number,Team name,Pit,Notes,Contact name,Contact phone\n9991,,A2,,,555-0199\n9992,Lime Works,,,Sam Example,'+1 555-0123";
    const before = JSON.stringify(await teams(t));
    const preview = await org.query(api.invTeams.importPreview, { csv });
    expect(preview.rows).toEqual([
      { line: 2, number: 9991, name: "Team name 9991", kind: "change", changes: ["Pit: A1 → A2", "Contact phone: +1 555-0142 → 555-0199"] },
      { line: 3, number: 9992, name: "Lime Works", kind: "add", changes: ["Status: Requested", "Contact name: Sam Example", "Contact phone: +1 555-0123"] },
    ]);
    expect(JSON.stringify(await teams(t))).toBe(before);
    expect(await org.mutation(api.invTeams.importTeams, { csv, check: preview.check })).toEqual({ added: 1, changed: 1 });
    expect(await org.query(api.invTeams.get, { number: 9991 })).toMatchObject({
      name: "Team name 9991", pit: "A2", notes: "Keep me", contacts: [{ name: "Robin Example", email: "robin@example.com", phone: "555-0199" }],
    });
    expect(await org.query(api.invTeams.get, { number: 9992 })).toMatchObject({ status: "requested", contacts: [{ phone: "+1 555-0123" }] });
  });
  test("if a team changed since the preview, nothing is saved", async () => {
    const { t, org } = await start();
    const teamId = await addTeam(t, 9991, { pit: "A1" });
    const csv = "Number,Pit\n9991,A2";
    const { check } = await org.query(api.invTeams.importPreview, { csv });
    await org.mutation(api.invTeams.setChecklist, { teamId, pit: "C9" });
    await expect(org.mutation(api.invTeams.importTeams, { csv, check })).rejects.toThrow(/changed since/);
    expect((await teams(t))[0]!.pit).toBe("C9");
  });
  test("a file with any problem saves nothing", async () => {
    const { t, org } = await start();
    const csv = "Number,Name\n9991,Good\n9992,\n9991,Again";
    const { problems, check } = await org.query(api.invTeams.importPreview, { csv });
    expect(problems.map((p) => p.line)).toEqual([3, 4]);
    await expect(org.mutation(api.invTeams.importTeams, { csv, check })).rejects.toThrow(/Nothing was imported/);
    expect(await teams(t)).toHaveLength(0);
  });
  test("500 teams with contacts at once", async () => {
    const { t, org } = await start(500);
    const csv = `Number,Name,Contact name,Phone\n${Array.from({ length: 500 }, (_, i) => `${i + 1},T${i},Sam Example,555-0123`).join("\n")}`;
    const { check } = await org.query(api.invTeams.importPreview, { csv });
    expect(await org.mutation(api.invTeams.importTeams, { csv, check })).toEqual({ added: 500, changed: 0 });
    expect((await org.mutation(api.invTeams.exportCsv, {})).count).toBe(500);
    expect(await teams(t)).toHaveLength(500);
  }, 30_000); // The simulated database reads the whole table for every lookup, which is slow on a busy machine.
});

describe("who can see what", () => {
  test("a queuer's list has accepted teams and exactly the allowed fields", async () => {
    const { t, org, queuer } = await start();
    const teamId = await addTeam(t, 9991, { notes: "SECRET NOTE" });
    await addTeam(t, 9992, { status: "requested" });
    await org.mutation(api.invTeams.setContact, { teamId, ...contact });
    const list = await queuer.query(api.invTeams.staffList, {});
    expect(list).toEqual([{ number: 9991, name: "Team name 9991", headcount: null, pit: null, played: 0, checkIn: "none", checkedOut: false }]);
    expect(JSON.stringify(await org.query(api.invTeams.list, {}))).not.toMatch(/Robin|-0142|SECRET/);
  });
  test("queuers and signed-out callers are refused by every organizer function", async () => {
    const { t, org, queuer } = await start();
    const teamId = await addTeam(t, 9991);
    await org.mutation(api.invTeams.setContact, { teamId, ...contact });
    const contactId = (await org.query(api.invTeams.get, { number: 9991 }))!.contacts[0]!.id;
    const calls = (c: Pick<T, "query" | "mutation">) => [
      () => c.query(api.invTeams.list, {}), () => c.query(api.invTeams.get, { number: 9991 }),
      () => c.mutation(api.invTeams.add, { number: 9993, name: "A", status: "requested", headcount: null, ...noContact }),
      () => c.mutation(api.invTeams.edit, { teamId, notes: "x" }), () => c.mutation(api.invTeams.setChecklist, { teamId, feeReceived: true }),
      () => c.mutation(api.invTeams.setStatus, { teamId, status: "withdrawn", evenIfInMatches: true }),
      () => c.mutation(api.invTeams.setContact, { teamId, ...contact }), () => c.mutation(api.invTeams.deleteContact, { contactId }),
      () => c.mutation(api.invTeams.exportCsv, {}), () => c.query(api.invTeams.importPreview, { csv: "Number\n1" }),
      () => c.mutation(api.invTeams.importTeams, { csv: "Number\n1", check: "" }),
    ];
    for (const call of calls(queuer)) await expect(call()).rejects.toThrow(/NOT_ALLOWED/);
    for (const call of calls(t)) await expect(call()).rejects.toThrow(/NOT_SIGNED_IN/);
    await expect(t.query(api.invTeams.staffList, {})).rejects.toThrow(/NOT_SIGNED_IN/);
  });
});
