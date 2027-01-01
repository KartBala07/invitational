/** The TV endpoint with the real board behind it. Starts running once convex/invBoard.ts has its `board` query. */
import { expect, test } from "vitest";
import { api, internal } from "../../convex/_generated/api";
import * as invBoard from "../../convex/invBoard";
import { hashToken, newToken } from "../../convex/invLib/tokens";
import { parseBoard } from "../../tv/logic";
import { setupWithEvent, staff } from "./setup";

const KEYS = ["announcement", "build", "delayMin", "eventName", "next", "now", "onField", "phase", "queuing", "utcOffsetMin"];

test.skipIf(!("board" in invBoard))("the reply is exactly the Board type, and the TV accepts it", async () => {
  const t = await setupWithEvent();
  const org = await staff(t);
  const started = await t.mutation(internal.invTv.startPairing, {});
  await org.as.mutation(api.invTv.approve, { code: started!.code, name: "Hall TV" });
  const polled = await t.mutation(internal.invTv.pollPairing, { pollHash: await hashToken("tvpoll", started!.pollToken) });
  if (polled.status !== "approved") throw new Error(polled.status);

  const reply = await t.fetch("/api/tv/board", { headers: { "X-TV-Token": polled.token } });
  expect(reply.status).toBe(200);
  const text = await reply.text();
  expect(Object.keys(JSON.parse(text) as object).sort()).toEqual(KEYS);
  expect(parseBoard(text)).not.toBeNull();
  expect((await t.fetch("/api/tv/board", { headers: { "X-TV-Token": newToken() } })).status).toBe(401);
});
