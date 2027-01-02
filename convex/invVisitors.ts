/** What a signed-out visitor sees on the event page, besides the date, place and announcements. Every field is named here on purpose. */
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { query } from "./_generated/server";
import { getEvent } from "./invEvent";
import { getQueue, matchAt } from "./invQueue";
import { getBlocks } from "./invSchedule";
import { matchName, placesOf, sidesOf } from "./invLib/matches";
import { dayZero, delayMinutes, delaySentence, isOnDay, projectDay } from "./invLib/schedule";
import { MINUTE } from "./invLib/time";

const vPlace = v.union(v.number(), v.null());
/** Team numbers by place, three a side. Null is an empty place. No names: one could be unchecked text from a form. */
const vMatch = v.union(v.null(), v.object({ label: v.string(), red: v.array(vPlace), blue: v.array(vPlace) }));

/** Null until the event is set up. Nothing about check-ins, issues, volunteers, needs or contacts. */
export const day = query({
  args: { now: v.number() },
  returns: v.union(v.null(), v.object({
    /** Plain text. Show it as text, never as HTML. */
    beforeYouCome: v.union(v.string(), v.null()),
    isEventDay: v.boolean(),
    /** "On time" or "5 minutes behind". Null on any other day. */
    sentence: v.union(v.string(), v.null()),
    schedule: v.array(v.object({
      title: v.string(), start: v.number(), end: v.number(),
      state: v.union(v.literal("done"), v.literal("running"), v.literal("next"), v.literal("later")),
    })),
    onField: vMatch, queuing: vMatch,
  })),
  handler: async (ctx, args) => {
    const event = await getEvent(ctx);
    if (!event) return null;
    // Anyone can call this, so the page's clock is only believed when it's nearly right.
    const server = Date.now();
    const now = Math.abs(args.now - server) <= 2 * MINUTE ? args.now : server;
    const zero = dayZero(event);
    const isEventDay = isOnDay(zero, now);
    const over = now >= event.endsAt;
    const blocks = over ? [] : await getBlocks(ctx);
    const queue = isEventDay ? await getQueue(ctx) : null;
    const show = (m: Doc<"invMatches"> | null) => m && { label: matchName(m.label), ...sidesOf(placesOf(m)) };
    return {
      beforeYouCome: over ? null : event.beforeYouCome ?? null,
      isEventDay,
      sentence: isEventDay && blocks.length > 0 ? delaySentence(delayMinutes(blocks, zero, now)) : null,
      // A block that was passed over isn't coming, so visitors don't need it.
      schedule: projectDay(blocks, zero, now).flatMap((b) => (b.state === "skipped" ? [] : [{ title: b.title, start: b.expectedStart, end: b.expectedEnd, state: b.state }])),
      onField: queue?.onField === undefined ? null : show(await matchAt(ctx, queue.onField)),
      queuing: queue?.queuing === undefined ? null : show(await matchAt(ctx, queue.queuing)),
    };
  },
});
