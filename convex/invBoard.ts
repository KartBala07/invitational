/** What the TV board shows. Team numbers and names only: see invLib/board.ts. */
import { v } from "convex/values";
import { components } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalQuery } from "./_generated/server";
import { tvAnnouncement } from "./invAnnouncements";
import { getEvent } from "./invEvent";
import { getQueue, matchAt, teamNames, upcoming } from "./invQueue";
import type { Board, BoardMatch } from "./invLib/board";
import type { Place } from "./invLib/matches";
import { notStarted } from "./invLib/queue";
import { dayZero, delayMinutes } from "./invLib/schedule";
import { offsetMinutes } from "./invLib/time";

const vTeam = v.object({ n: v.number(), name: v.string(), place: v.optional(v.number()) });
const vMatch = v.object({ label: v.string(), red: v.array(vTeam), blue: v.array(vTeam) });

export const board = internalQuery({
  args: { now: v.number() },
  returns: v.object({
    build: v.string(), now: v.number(), utcOffsetMin: v.number(), eventName: v.string(),
    phase: v.union(v.literal("waiting"), v.literal("running"), v.literal("finished")),
    onField: v.union(v.null(), vMatch), queuing: v.union(v.null(), vMatch), next: v.array(vMatch),
    delayMin: v.number(), announcement: v.union(v.null(), v.string()),
  }),
  handler: async (ctx, { now }): Promise<Board> => {
    const site = await ctx.runQuery(components.staticHosting.lib.getCurrentDeployment, {});
    const build = site?.currentDeploymentId ?? "dev";
    const event = await getEvent(ctx);
    if (!event) {
      return {
        build, now, utcOffsetMin: 0, eventName: "Citrus Invitational", phase: "waiting",
        onField: null, queuing: null, next: [], delayMin: 0, announcement: null,
      };
    }
    const queue = await getQueue(ctx);
    const [onField, queuing, next, blocks, announcement] = await Promise.all([
      queue.onField === undefined ? null : matchAt(ctx, queue.onField),
      queue.queuing === undefined ? null : matchAt(ctx, queue.queuing),
      upcoming(ctx, queue, 6),
      ctx.db.query("invBlocks").withIndex("by_plannedStartMin").take(200),
      tvAnnouncement(ctx, now),
    ]);
    const names = await teamNames(ctx, [onField, queuing, ...next]);
    const show = (m: Doc<"invMatches">): BoardMatch => {
      const side = (places: Place[]) => places.flatMap((n, i) => (n === null ? [] : [{ n, name: names.get(n) ?? "", ...(places.slice(0, i).includes(null) ? { place: i + 1 } : {}) }]));
      return { label: m.label, red: side(m.red), blue: side(m.blue) };
    };
    return {
      build, now, utcOffsetMin: offsetMinutes(now, event.timeZone), eventName: event.name,
      phase: queue.finished ? "finished" : notStarted(queue) ? "waiting" : "running",
      onField: onField && show(onField), queuing: queuing && show(queuing), next: next.map(show),
      delayMin: delayMinutes(blocks, dayZero(event), now), announcement,
    };
  },
});
