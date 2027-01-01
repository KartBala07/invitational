import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import type { Board } from "../../convex/invLib/board";
import { newToken } from "../../convex/invLib/tokens";
import { setupWithEvent, staff, type T } from "./setup";

const BOARD: Board = {
  build: "b1", now: 0, utcOffsetMin: -420, eventName: "Citrus Invitational", phase: "running",
  onField: null, queuing: { label: "25", red: [{ n: 9991, name: "Test Lemons" }], blue: [{ n: 9994, name: "Test Limes" }] },
  next: [], delayMin: 18, announcement: null,
};

// The real board has its own tests (and tv-real-board.test.ts). Here only what guards it matters.
vi.mock("../../convex/invBoard.ts", async () => {
  const { internalQuery } = await import("../../convex/_generated/server");
  const { v } = await import("convex/values");
  return { board: internalQuery({ args: { now: v.number() }, handler: (_ctx, { now }) => ({ ...BOARD, now }) }) };
});
// The lead routes these in http.ts; route them here so the tests don't depend on that file.
vi.mock("../../convex/http.ts", async () => {
  const { httpRouter } = await import("convex/server");
  const tv = await import("../../convex/invTv");
  const http = httpRouter();
  http.route({ path: "/api/tv/pair/start", method: "POST", handler: tv.pairStart });
  http.route({ path: "/api/tv/pair/poll", method: "POST", handler: tv.pairPoll });
  http.route({ path: "/api/tv/board", method: "GET", handler: tv.board });
  return { default: http };
});

// convex-test nudges the clock by a few ms to keep creation times unique, so leave a second either side.
const SEC = 1000, MIN = 60 * SEC, HOUR = 60 * MIN;
const near = (at: number) => expect.closeTo(at, -2) as number;
const post = (t: T, path: string, body: string, type = "application/json") =>
  t.fetch(path, { method: "POST", headers: { "Content-Type": type }, body });
const start = async (t: T) => {
  const reply = await post(t, "/api/tv/pair/start", "{}");
  expect(reply.status).toBe(200);
  return (await reply.json()) as { code: string; pollToken: string; expiresAt: number };
};
const poll = async (t: T, pollToken: string) => {
  const reply = await post(t, "/api/tv/pair/poll", JSON.stringify({ pollToken }));
  return { http: reply.status, ...((await reply.json()) as { status?: string; token?: string; error?: string }) };
};
const getBoard = (t: T, token?: string) => t.fetch("/api/tv/board", { headers: token === undefined ? {} : { "X-TV-Token": token } });
async function pair(t: T, organizer: Awaited<ReturnType<typeof staff>>, name = "Hall TV") {
  const { code, pollToken } = await start(t);
  expect(await organizer.as.mutation(api.invTv.approve, { code, name })).toEqual({ ok: true });
  const { token } = await poll(t, pollToken);
  return { code, pollToken, token: token! };
}

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });
const pass = (ms: number) => { vi.setSystemTime(Date.now() + ms); };

describe("pairing", () => {
  test("code, approval, token, board", async () => {
    const t = await setupWithEvent();
    const org = await staff(t);
    const { code, pollToken, expiresAt } = await start(t);
    expect(code).toMatch(/^[2-9A-Z]{6}$/);
    expect(expiresAt).toEqual(near(Date.now() + 10 * MIN));
    expect(await poll(t, pollToken)).toEqual({ http: 200, status: "waiting" });
    // Typed with a space and in lower case.
    expect(await org.as.mutation(api.invTv.approve, { code: ` ${code.slice(0, 3)} ${code.slice(3)}`.toLowerCase(), name: " Hall  TV " })).toEqual({ ok: true });
    const { status, token } = await poll(t, pollToken);
    expect(status).toBe("approved");
    const reply = await getBoard(t, token);
    expect(reply.status).toBe(200);
    expect(reply.headers.get("Cache-Control")).toBe("no-store");
    expect(reply.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(reply.headers.get("Access-Control-Allow-Origin")).toBeNull();
    expect(await reply.json()).toEqual({ ...BOARD, now: near(Date.now()) });
    expect(await org.as.query(api.invTv.list, {})).toEqual([
      expect.objectContaining({ name: "Hall TV", approvedAt: near(Date.now()), lastSeenAt: near(Date.now()) }),
    ]);
  });

  test("only hashes are stored, and the list never returns them", async () => {
    const t = await setupWithEvent();
    const org = await staff(t);
    const { code, pollToken, token } = await pair(t, org);
    const stored = JSON.stringify(await t.run(async (ctx) => [
      await ctx.db.query("invTvPairings").take(10), await ctx.db.query("invTvs").take(10), await ctx.db.query("invHistory").take(10),
    ]));
    for (const secret of [code, pollToken, token]) expect(stored).not.toContain(secret);
    const [row] = await org.as.query(api.invTv.list, {});
    expect(Object.keys(row!).sort()).toEqual(["approvedAt", "expiresAt", "id", "lastSeenAt", "name"]);
  });

  test("a code works once; wrong, used and expired codes get the same answer", async () => {
    const t = await setupWithEvent();
    const org = await staff(t);
    const { code } = await pair(t, org);
    const late = await start(t);
    const used = await org.as.mutation(api.invTv.approve, { code, name: "Second TV" });
    const wrong = await org.as.mutation(api.invTv.approve, { code: "ZZZZZZ", name: "Second TV" });
    pass(10 * MIN + SEC);
    const expired = await org.as.mutation(api.invTv.approve, { code: late.code, name: "Second TV" });
    expect(used).toMatchObject({ ok: false });
    expect(wrong).toEqual(used);
    expect(expired).toEqual(used);
    expect(await poll(t, late.pollToken)).toEqual({ http: 200, status: "expired" });
    expect(await org.as.query(api.invTv.list, {})).toHaveLength(1);
  });

  test("wrong codes count: the right one is refused after ten tries", async () => {
    const t = await setupWithEvent();
    const org = await staff(t);
    const { code } = await start(t);
    for (let i = 0; i < 10; i++) await org.as.mutation(api.invTv.approve, { code: "ZZZZZZ", name: "TV" });
    expect(await org.as.mutation(api.invTv.approve, { code, name: "TV" })).toMatchObject({ ok: false, message: expect.stringMatching(/Too many/) as string });
    // Another organizer isn't held up.
    expect(await (await staff(t)).as.mutation(api.invTv.approve, { code, name: "TV" })).toEqual({ ok: true });
  });

  test("a lost reply can be fetched again, which replaces the token", async () => {
    const t = await setupWithEvent();
    const { pollToken, token: lost } = await pair(t, await staff(t));
    const { token } = await poll(t, pollToken);
    expect(token).not.toBe(lost);
    expect((await getBoard(t, lost)).status).toBe(401);
    expect((await getBoard(t, token)).status).toBe(200);
  });

  test("a stolen poll token is useless once the TV has used its token", async () => {
    const t = await setupWithEvent();
    const { pollToken, token } = await pair(t, await staff(t));
    expect((await getBoard(t, token)).status).toBe(200);
    expect(await poll(t, pollToken)).toEqual({ http: 200, status: "expired" });
    expect((await getBoard(t, token)).status).toBe(200);
  });

  test("an unused token can't be collected forever, but a last-second approval still works", async () => {
    const t = await setupWithEvent();
    const org = await staff(t);
    const { code, pollToken } = await start(t);
    pass(10 * MIN - SEC);
    await org.as.mutation(api.invTv.approve, { code, name: "TV" });
    pass(5000);
    expect((await poll(t, pollToken)).status).toBe("approved");
    pass(2 * MIN + SEC);
    expect((await poll(t, pollToken)).status).toBe("expired");
  });

  test("limits: too many starts, and too many polls from one TV", async () => {
    const t = await setupWithEvent();
    const { pollToken } = await start(t);
    let limited = 0;
    for (let i = 0; i < 41; i++) if ((await poll(t, pollToken)).http === 429) limited++;
    expect(limited).toBe(1);
    for (let i = 0; i < 29; i++) await start(t);
    expect((await post(t, "/api/tv/pair/start", "{}")).status).toBe(429);
  });

  test("bad requests get a 4xx and no details", async () => {
    const t = await setupWithEvent();
    for (const body of ["", "{", "[]", "null", "\"x\""]) expect((await post(t, "/api/tv/pair/start", body)).status).toBe(400);
    for (const body of ["{}", '{"pollToken":5}', '{"pollToken":"short"}', "nope"]) expect((await post(t, "/api/tv/pair/poll", body)).status).toBe(400);
    expect((await post(t, "/api/tv/pair/start", "{}", "text/plain")).status).toBe(400);
    const big = await post(t, "/api/tv/pair/poll", JSON.stringify({ pollToken: "x".repeat(2000) }));
    expect(big.status).toBe(413);
    expect(await big.json()).toEqual({ error: "too_large" });
    expect(await poll(t, newToken())).toEqual({ http: 200, status: "expired" });
  });
});

describe("the board needs a live token", () => {
  test("missing, malformed, unknown, and the poll token are all 401 JSON", async () => {
    const t = await setupWithEvent();
    const { pollToken } = await pair(t, await staff(t));
    for (const token of [undefined, "", "abc", newToken(), pollToken, "x".repeat(5000)]) {
      const reply = await getBoard(t, token);
      expect(reply.status).toBe(401);
      expect(await reply.json()).toEqual({ error: "unpaired" });
    }
  });

  test("unpairing works at once, before or after the token is collected", async () => {
    const t = await setupWithEvent();
    const org = await staff(t);
    const { token } = await pair(t, org);
    expect((await getBoard(t, token)).status).toBe(200);
    const [tv] = await org.as.query(api.invTv.list, {});
    await org.as.mutation(api.invTv.unpair, { id: tv!.id });
    expect((await getBoard(t, token)).status).toBe(401);
    expect(await org.as.query(api.invTv.list, {})).toEqual([]);
    await org.as.mutation(api.invTv.unpair, { id: tv!.id }); // a second tap is harmless

    const second = await start(t);
    await org.as.mutation(api.invTv.approve, { code: second.code, name: "TV" });
    const [tv2] = await org.as.query(api.invTv.list, {});
    await org.as.mutation(api.invTv.unpair, { id: tv2!.id });
    expect((await poll(t, second.pollToken)).status).toBe("expired");
  });

  test("the token ends 12 hours after the event, and lasts at least 12 hours", async () => {
    const t = await setupWithEvent();
    const org = await staff(t);
    const { token } = await pair(t, org);
    const endsAt = await t.run(async (ctx) => (await ctx.db.query("invEvent").first())!.endsAt);
    vi.setSystemTime(endsAt + 12 * HOUR - SEC);
    expect((await getBoard(t, token)).status).toBe(200);
    vi.setSystemTime(endsAt + 12 * HOUR + SEC);
    expect((await getBoard(t, token)).status).toBe(401);

    const after = await staff(t);
    const { token: later } = await pair(t, after);
    pass(12 * HOUR - SEC);
    expect((await getBoard(t, later)).status).toBe(200);
    pass(2 * SEC);
    expect((await getBoard(t, later)).status).toBe(401);
  });

  test("last seen is saved at most once a minute", async () => {
    const t = await setupWithEvent();
    const { token } = await pair(t, await staff(t));
    const seen = () => t.run(async (ctx) => (await ctx.db.query("invTvs").first())!.lastSeenAt);
    await getBoard(t, token);
    const first = await seen();
    pass(58 * SEC); await getBoard(t, token);
    expect(await seen()).toBe(first);
    pass(3 * SEC); await getBoard(t, token);
    expect(await seen()).toBeGreaterThan(first! + MIN - 1);
  });
});

describe("staff functions", () => {
  test("queuers and signed-out people are refused", async () => {
    const t = await setupWithEvent();
    await pair(t, await staff(t));
    const id = await t.run(async (ctx) => (await ctx.db.query("invTvs").first())!._id);
    for (const who of [t, (await staff(t, "queuer")).as]) {
      await expect(who.query(api.invTv.list, {})).rejects.toThrow();
      await expect(who.mutation(api.invTv.approve, { code: "ABCDEF", name: "TV" })).rejects.toThrow();
      await expect(who.mutation(api.invTv.unpair, { id })).rejects.toThrow();
      await expect(who.mutation(api.invTv.rename, { id, name: "TV" })).rejects.toThrow();
    }
  });

  test("rename, with names checked", async () => {
    const t = await setupWithEvent();
    const org = await staff(t);
    await pair(t, org);
    const [tv] = await org.as.query(api.invTv.list, {});
    await org.as.mutation(api.invTv.rename, { id: tv!.id, name: "Gym TV" });
    expect((await org.as.query(api.invTv.list, {}))[0]!.name).toBe("Gym TV");
    await expect(org.as.mutation(api.invTv.rename, { id: tv!.id, name: " " })).rejects.toThrow();
    const { code } = await start(t);
    expect(await org.as.mutation(api.invTv.approve, { code, name: "x".repeat(41) })).toMatchObject({ ok: false });
  });

  test("approving clears out dead TVs, and there is a top number", async () => {
    const t = await setupWithEvent();
    const org = await staff(t);
    const add = (count: number, dead: boolean) => t.run(async (ctx) => {
      for (let i = 0; i < count; i++) {
        await ctx.db.insert("invTvs", { name: "x", approvedBy: org.id, approvedAt: 0, expiresAt: dead ? 1 : Date.now() + HOUR });
      }
    });
    await add(10, true);
    await pair(t, org);
    expect(await t.run(async (ctx) => (await ctx.db.query("invTvs").take(50)).length)).toBe(1);
    await add(29, false);
    expect(await org.as.mutation(api.invTv.approve, { code: (await start(t)).code, name: "TV" })).toMatchObject({ ok: false, message: expect.stringMatching(/Unpair/) as string });
  });
});

test("cleanup deletes expired pairings in batches and keeps live ones", async () => {
  const t = await setupWithEvent();
  await t.run(async (ctx) => {
    for (let i = 0; i < 450; i++) await ctx.db.insert("invTvPairings", { codeHash: `c${i}`, pollHash: `p${i}`, expiresAt: 1 });
  });
  const { pollToken } = await start(t);
  const left = () => t.run(async (ctx) => (await ctx.db.query("invTvPairings").take(1000)).length);
  await t.mutation(internal.invTv.cleanup, {});
  expect(await left()).toBe(251);
  const queued = await t.run(async (ctx) => (await ctx.db.system.query("_scheduled_functions").take(5)).length);
  expect(queued).toBe(1); // the next batch books itself
  await t.mutation(internal.invTv.cleanup, {});
  await t.mutation(internal.invTv.cleanup, {});
  expect(await left()).toBe(1);
  expect((await poll(t, pollToken)).status).toBe("waiting");
});
