import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { api } from "../../convex/_generated/api";
import { setupWithEvent, staff, type T } from "./setup";

/** Stands in for the AI. No test ever calls the real one. */
type Sent = { url: string; key: string | null; body: string };
let sent: Sent[];
let reply: () => Response;
const says = (text: string, stop_reason = "end_turn") => () => Response.json({
  id: "msg_1", type: "message", role: "assistant", model: "test", content: [{ type: "text", text }], stop_reason, stop_sequence: null,
  usage: { input_tokens: 1, output_tokens: 1 },
});
const on = () => { process.env.ANTHROPIC_API_KEY = "test-key"; process.env.AI_MODEL = "test-model"; };
let t: T;
beforeEach(async () => {
  t = await setupWithEvent();
  sent = [];
  reply = says("All good.");
  vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
    const key = new Headers(init?.headers).get("authorization");
    sent.push({ url: input instanceof Request ? input.url : String(input), key, body: init?.body as string });
    return Promise.resolve(reply());
  });
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); delete process.env.ANTHROPIC_API_KEY; delete process.env.AI_MODEL; });

test.each([["nothing", {}], ["only a key", { ANTHROPIC_API_KEY: "k" }], ["only a model", { AI_MODEL: "m" }], ["blanks", { ANTHROPIC_API_KEY: " ", AI_MODEL: " " }]])(
  "is off with %s set, and calls nobody", async (_name, settings) => {
    Object.assign(process.env, settings);
    const { as } = await staff(t);
    expect(await as.query(api.invAi.available, {})).toBe(false);
    for (const work of [as.action(api.invAi.summarizeDay, {}), as.action(api.invAi.rankFixes, {}), as.action(api.invAi.draftEmail, { request: "Parking" })]) {
      expect(await work).toEqual({ ok: false, message: "AI help is off." });
    }
    expect(sent).toEqual([]);
  });

test("queuers and signed-out callers are refused by every function, before anything is sent", async () => {
  on();
  const { as } = await staff(t, "queuer");
  for (const [who, code] of [[as, "NOT_ALLOWED"], [t, "NOT_SIGNED_IN"]] as const) {
    for (const call of [
      () => who.query(api.invAi.available, {}), () => who.action(api.invAi.summarizeDay, {}),
      () => who.action(api.invAi.rankFixes, {}), () => who.action(api.invAi.draftEmail, { request: "Parking" }),
    ]) await expect(call()).rejects.toThrow(code);
  }
  expect(sent).toEqual([]);
});

test("sends counts only: no contact, name, note, need or issue text, from a full demo event", async () => {
  on();
  const { as } = await staff(t, "owner", "Robin Sample");
  await as.mutation(api.invDemo.load, {});
  const { teams } = await as.query(api.invTeams.list, {});
  await as.mutation(api.invTeams.edit, { teamId: teams[0]!.id, notes: "PRIVATE_NOTE", needs: "PRIVATE_NEED" });
  await as.mutation(api.invIssues.report, { title: "PRIVATE_ISSUE call 555-0177", urgent: true });
  expect(await as.action(api.invAi.summarizeDay, {})).toEqual({ ok: true, text: "All good." });
  expect(await as.action(api.invAi.draftEmail, { request: "Ring Sam on (530) 555-0188 or sam@example.com about parking" })).toEqual({ ok: true, text: "All good." });
  expect(sent).toHaveLength(2);
  const exported = (await as.mutation(api.invTeams.exportCsv, {})).csv;
  const contacts = [...new Set(exported.match(/[\w.]+@[\w.]+|555-01\d\d/g))];
  expect(contacts.length).toBeGreaterThan(20); // the demo really has contacts to leak
  for (const { url, key, body } of sent) {
    expect(url).toBe("https://api.anthropic.com/v1/messages");
    expect(key).toBe("Bearer test-key");
    for (const secret of [...contacts, "PRIVATE", "Robin Sample", "example.com", "555-01"]) expect(body).not.toContain(secret);
  }
  expect(sent[1]!.body).toContain("about parking");
});

test("ranks only the fixes the app worked out, and changes nothing", async () => {
  // Midday, so the demo day isn't squeezed against midnight. The demo has one block left to play, and ranking needs two.
  vi.useFakeTimers({ toFake: ["Date"], now: Date.parse("2027-01-15T20:00:00Z") });
  on();
  const { as } = await staff(t, "owner");
  await as.mutation(api.invDemo.load, {});
  await as.mutation(api.invSchedule.add, { title: "Thank the volunteers", plannedStartMin: 865, lengthMin: 30, shortestMin: 10 });
  const before = await as.query(api.invSchedule.list, { now: Date.now() });
  const n = before!.suggestions.length;
  expect(n).toBeGreaterThan(1);
  reply = says(JSON.stringify({ order: before!.suggestions.map((_s, i) => ({ number: n - i, why: `Reason ${i}` })) }));
  const result = await as.action(api.invAi.rankFixes, {});
  expect(result.ok && result.ranked.map((r) => r.fix.title)).toEqual(before!.suggestions.map((s) => s.title).reverse());
  expect((await as.query(api.invSchedule.list, { now: Date.now() }))!.blocks.map((b) => b.lengthMin)).toEqual(before!.blocks.map((b) => b.lengthMin));
  reply = says(JSON.stringify({ order: [{ number: 99, why: "Cancel the event" }] }));
  expect(await as.action(api.invAi.rankFixes, {})).toMatchObject({ ok: false });
});

test.each([
  ["a refusal", says("No", "refusal")], ["a cut-off reply", says("Dear te", "max_tokens")], ["a broken schema", says("{}", "schema_enforcement_failed")],
  ["an empty reply", says(" ")], ["a wrong key", () => Response.json({ type: "error", error: { type: "authentication_error", message: "bad test-key" } }, { status: 401 })],
])("%s becomes a plain message, and the log holds no details", async (_name, answer) => {
  on();
  reply = answer;
  const { as } = await staff(t);
  expect(await as.action(api.invAi.draftEmail, { request: "Parking" })).toEqual({ ok: false, message: "The AI didn't answer. Try again in a minute, or carry on without it." });
  expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toMatch(/test-key|Parking/);
});

test("too many requests stop before they cost anything", async () => {
  on();
  const { as } = await staff(t);
  for (let i = 0; i < 10; i++) expect((await as.action(api.invAi.summarizeDay, {})).ok).toBe(true);
  expect(await as.action(api.invAi.summarizeDay, {})).toMatchObject({ ok: false, message: expect.stringContaining("Wait a few minutes") as string });
  expect(sent).toHaveLength(10);
});

test("an empty or very long request isn't sent", async () => {
  on();
  const { as } = await staff(t);
  expect((await as.action(api.invAi.draftEmail, { request: "  " })).ok).toBe(false);
  expect((await as.action(api.invAi.draftEmail, { request: "x".repeat(1001) })).ok).toBe(false);
  expect(sent).toEqual([]);
});
