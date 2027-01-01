/** TV pairing, and the board endpoint a paired TV polls. Contract: docs/DESIGN.md, "TV". */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { httpAction, internalMutation, internalQuery, mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { jsonReply } from "./invLib/headers";
import { requireOrganizer } from "./access";
import { getEvent } from "./invEvent";
import { fail } from "./invLib/errors";
import { logHistory } from "./invLib/history";
import { limits } from "./invLib/limits";
import { HOUR, MINUTE } from "./invLib/time";
import { hashToken, looksLikeToken, newCode, newToken, normalizeCode } from "./invLib/tokens";
import { cleanLine } from "./invLib/validate";

const CODE_LENGTH = 6;
const PAIRING_MS = 10 * MINUTE;
/** After approval the code is spent, but the TV always gets at least this long to collect its token. */
const COLLECT_MS = 2 * MINUTE;
const TV_EXTRA_MS = 12 * HOUR;
const SEEN_EVERY_MS = MINUTE;
const MAX_TVS = 30;
const MAX_BODY_BYTES = 1024;
const CLEANUP_BATCH = 200;

// One message, so a guess never learns whether a code existed.
const CODE_FAILED = "That code isn't working. Type the code on the TV now. Each code works once, for 10 minutes.";

/** An announcement can stay up, or a delay lag, by at most this much. */
const SAME_MOMENT_MS = 10_000;

const isLive = (tv: Doc<"invTvs">, now: number) => tv.revokedAt === undefined && tv.expiresAt > now;

// ---- What the TV calls -------------------------------------------------------------------------

/** Public: anyone may ask for a code. It is worth nothing until an organizer types it in. */
export const startPairing = internalMutation({
  args: {},
  returns: v.union(v.null(), v.object({ code: v.string(), pollToken: v.string(), expiresAt: v.number() })),
  handler: async (ctx) => {
    if (!(await limits.limit(ctx, "pairStartOverall")).ok) return null;
    let code: string, codeHash: string;
    do {
      code = newCode(CODE_LENGTH);
      codeHash = await hashToken("tvcode", code);
    } while (await pairingByCode(ctx, codeHash));
    const pollToken = newToken();
    const expiresAt = Date.now() + PAIRING_MS;
    await ctx.db.insert("invTvPairings", { codeHash, pollHash: await hashToken("tvpoll", pollToken), expiresAt });
    return { code, pollToken, expiresAt };
  },
});

const pairingByCode = (ctx: QueryCtx | MutationCtx, codeHash: string) =>
  ctx.db.query("invTvPairings").withIndex("by_codeHash", (q) => q.eq("codeHash", codeHash)).unique();

/** Public: the poll token is the credential. Each approved poll replaces the TV token, until the TV first uses one. */
export const pollPairing = internalMutation({
  args: { pollHash: v.string() },
  returns: v.union(
    v.object({ status: v.literal("waiting") }),
    v.object({ status: v.literal("approved"), token: v.string() }),
    v.object({ status: v.literal("expired") }),
    v.object({ status: v.literal("limited") }),
  ),
  handler: async (ctx, { pollHash }) => {
    const now = Date.now();
    const pairing = await ctx.db.query("invTvPairings").withIndex("by_pollHash", (q) => q.eq("pollHash", pollHash)).unique();
    // Before the limit, so made-up tokens can't fill the limiter's table.
    if (!pairing || pairing.expiresAt <= now) return { status: "expired" as const };
    if (!(await limits.limit(ctx, "pairPollPerTv", { key: pollHash })).ok) return { status: "limited" as const };
    if (!pairing.tvId) return { status: "waiting" as const };
    const tv = await ctx.db.get("invTvs", pairing.tvId);
    if (!tv || !isLive(tv, now) || tv.lastSeenAt !== undefined) return { status: "expired" as const };
    const token = newToken();
    await ctx.db.patch("invTvs", tv._id, { tokenHash: await hashToken("tv", token) });
    return { status: "approved" as const, token };
  },
});

const tvByHash = async (ctx: QueryCtx | MutationCtx, tokenHash: string) => {
  const tv = await ctx.db.query("invTvs").withIndex("by_tokenHash", (q) => q.eq("tokenHash", tokenHash)).unique();
  return tv && isLive(tv, Date.now()) ? tv : null;
};
const seenLately = (tv: Doc<"invTvs">) => tv.lastSeenAt !== undefined && Date.now() - tv.lastSeenAt < SEEN_EVERY_MS;

/** Is this the hash of a paired TV's token, and is it time to note that it was seen? */
export const checkTv = internalQuery({
  args: { tokenHash: v.string() },
  returns: v.object({ paired: v.boolean(), markSeen: v.boolean() }),
  handler: async (ctx, { tokenHash }) => {
    const tv = await tvByHash(ctx, tokenHash);
    return { paired: tv !== null, markSeen: tv !== null && !seenLately(tv) };
  },
});

/** The first call also ends pairing: after it the poll token can't fetch another TV token. */
export const markSeen = internalMutation({
  args: { tokenHash: v.string() },
  returns: v.boolean(),
  handler: async (ctx, { tokenHash }) => {
    const tv = await tvByHash(ctx, tokenHash);
    if (!tv) return false;
    if (!seenLately(tv)) await ctx.db.patch("invTvs", tv._id, { lastSeenAt: Date.now() });
    return true;
  },
});

const json = (status: number, body: unknown) => jsonReply(body, status);
const error = (status: number, name: "bad_request" | "too_large" | "too_many" | "unpaired" | "unavailable") => json(status, { error: name });

/**
 * A small JSON object from the body, or the reply to send instead. Insisting on the JSON
 * content type keeps other websites from calling this through a visitor's browser.
 */
async function readBody(request: Request): Promise<Record<string, unknown> | Response> {
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("Content-Type") ?? "")) return error(400, "bad_request");
  if (Number(request.headers.get("Content-Length") ?? 0) > MAX_BODY_BYTES) return error(413, "too_large");
  try {
    let text = "", size = 0;
    const reader = request.body?.getReader();
    const decoder = new TextDecoder();
    while (reader) {
      const { done, value } = await reader.read() as { done: boolean; value?: Uint8Array };
      if (done || !value) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return error(413, "too_large");
      }
      text += decoder.decode(value, { stream: true });
    }
    const parsed: unknown = JSON.parse(text + decoder.decode());
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) return parsed as Record<string, unknown>;
  } catch { /* not JSON, or the connection dropped */ }
  return error(400, "bad_request");
}

/** POST /api/tv/pair/start */
export const pairStart = httpAction(async (ctx, request) => {
  const body = await readBody(request);
  if (body instanceof Response) return body;
  const started = await ctx.runMutation(internal.invTv.startPairing, {});
  return started ? json(200, started) : error(429, "too_many");
});

/** POST /api/tv/pair/poll */
export const pairPoll = httpAction(async (ctx, request) => {
  const body = await readBody(request);
  if (body instanceof Response) return body;
  if (typeof body.pollToken !== "string" || !looksLikeToken(body.pollToken)) return error(400, "bad_request");
  const result = await ctx.runMutation(internal.invTv.pollPairing, { pollHash: await hashToken("tvpoll", body.pollToken) });
  return result.status === "limited" ? error(429, "too_many") : json(200, result);
});

/** GET /api/tv/board. The TV token opens this and nothing else. */
export const board = httpAction(async (ctx, request) => {
  const token = request.headers.get("X-TV-Token") ?? "";
  if (!looksLikeToken(token)) return error(401, "unpaired");
  const tokenHash = await hashToken("tv", token);
  const tv = await ctx.runQuery(internal.invTv.checkTv, { tokenHash });
  if (!tv.paired) return error(401, "unpaired");
  if (tv.markSeen && !(await ctx.runMutation(internal.invTv.markSeen, { tokenHash }))) return error(401, "unpaired");
  // Asking about the same moment lets Convex reuse one answer for every TV until something changes,
  // which saves most of the database reading. Only the clock needs the exact time.
  const now = Date.now();
  const data = await ctx.runQuery(internal.invBoard.board, { now: now - (now % SAME_MOMENT_MS) });
  return json(200, { ...data, now });
});

// ---- What organizers call ----------------------------------------------------------------------

/** Returns failures instead of throwing, so wrong codes count against the limit. */
export const approve = mutation({
  args: { code: v.string(), name: v.string() },
  returns: v.union(v.object({ ok: v.literal(true) }), v.object({ ok: v.literal(false), message: v.string() })),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const no = (message: string) => ({ ok: false as const, message });
    if (!(await limits.limit(ctx, "pairApprovePerPerson", { key: me._id })).ok) return no("Too many tries. Wait a few minutes, then try again.");
    const name = cleanLine(args.name, "TV name", 40);
    if (!name.ok) return no(name.message);

    const now = Date.now();
    const code = normalizeCode(args.code);
    const pairing = code.length === CODE_LENGTH ? await pairingByCode(ctx, await hashToken("tvcode", code)) : null;
    if (!pairing || pairing.tvId || pairing.expiresAt <= now) return no(CODE_FAILED);

    // Clearing out dead rows here keeps this table at MAX_TVS rows or fewer.
    const tvs = await ctx.db.query("invTvs").take(MAX_TVS + 1);
    const dead = tvs.filter((tv) => !isLive(tv, now));
    for (const tv of dead) await ctx.db.delete("invTvs", tv._id);
    if (tvs.length - dead.length >= MAX_TVS) return no(`There are already ${MAX_TVS} TVs. Unpair one you don't use, then try again.`);

    const event = await getEvent(ctx);
    const tvId = await ctx.db.insert("invTvs", {
      name: name.value, approvedBy: me._id, approvedAt: now, expiresAt: Math.max(event?.endsAt ?? 0, now) + TV_EXTRA_MS,
    });
    await ctx.db.patch("invTvPairings", pairing._id, { tvId, expiresAt: Math.max(pairing.expiresAt, now + COLLECT_MS) });
    await logHistory(ctx, me, "Paired a TV", name.value);
    return { ok: true as const };
  },
});

export const list = query({
  args: {},
  returns: v.array(v.object({
    id: v.id("invTvs"), name: v.string(), approvedAt: v.number(), lastSeenAt: v.union(v.null(), v.number()), expiresAt: v.number(),
  })),
  handler: async (ctx) => {
    await requireOrganizer(ctx);
    const tvs = await ctx.db.query("invTvs").take(MAX_TVS);
    return tvs.filter((tv) => tv.revokedAt === undefined).map((tv) => ({
      id: tv._id, name: tv.name, approvedAt: tv.approvedAt, lastSeenAt: tv.lastSeenAt ?? null, expiresAt: tv.expiresAt,
    }));
  },
});

/** The TV's next request is refused. */
export const unpair = mutation({
  args: { id: v.id("invTvs") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const me = await requireOrganizer(ctx);
    const tv = await ctx.db.get("invTvs", id);
    if (!tv || tv.revokedAt !== undefined) return null; // already done, perhaps by someone else
    await ctx.db.patch("invTvs", id, { revokedAt: Date.now(), tokenHash: undefined });
    await logHistory(ctx, me, "Unpaired a TV", tv.name);
    return null;
  },
});

export const rename = mutation({
  args: { id: v.id("invTvs"), name: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const me = await requireOrganizer(ctx);
    const name = cleanLine(args.name, "TV name", 40);
    if (!name.ok) fail("INVALID", name.message);
    const tv = await ctx.db.get("invTvs", args.id);
    if (!tv || tv.revokedAt !== undefined) fail("NOT_FOUND", "That TV isn't paired any more.");
    if (tv.name === name.value) return null;
    await ctx.db.patch("invTvs", args.id, { name: name.value });
    await logHistory(ctx, me, "Renamed a TV", name.value);
    return null;
  },
});

// ---- Scheduled ---------------------------------------------------------------------------------

/** Delete expired pairings. Runs itself again while there are more. */
export const cleanup = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx): Promise<null> => {
    const old = await ctx.db.query("invTvPairings").withIndex("by_expiresAt", (q) => q.lt("expiresAt", Date.now())).take(CLEANUP_BATCH);
    for (const pairing of old) await ctx.db.delete("invTvPairings", pairing._id);
    if (old.length === CLEANUP_BATCH) await ctx.scheduler.runAfter(0, internal.invTv.cleanup, {});
    return null;
  },
});
