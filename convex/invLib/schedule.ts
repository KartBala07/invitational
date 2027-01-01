/** Pure schedule rules. No database or clock access: the time is passed in. */
import type { Doc } from "../_generated/dataModel";
import { DAY, MINUTE, zonedTime } from "./time";

export type Block = Pick<
  Doc<"invBlocks">, "title" | "plannedStartMin" | "lengthMin" | "shortestMin" | "mustEndMin" | "startedAt" | "doneAt"
>;
/** "skipped": never started, and a block planned after it has been. It no longer pushes the day. */
export type BlockState = "done" | "running" | "next" | "later" | "skipped";
export type Projection = {
  state: BlockState;
  expectedStart: number;
  expectedEnd: number;
  /** Whole minutes past the must-end time. 0 when it will make it. */
  missesMustEndBy: number;
};
export type Suggestion = { index: number; fromMin: number; toMin: number; savesMin: number };

/**
 * The moment "0 minutes after midnight" counts from. Blocks are wall-clock times, so on the
 * days the clocks change this is an hour away from the real midnight. Noon is always safe.
 */
export function dayZero(event: { date: string; timeZone: string }): number {
  return zonedTime(event.date, 12 * 60, event.timeZone) - 12 * 60 * MINUTE;
}

export const isOnDay = (dayStartsAt: number, now: number) => now >= dayStartsAt && now < dayStartsAt + DAY;

/** The page's clock if it is believable, otherwise the server's. */
export function trustedNow(fromPage: number, server: number): number {
  return Math.abs(fromPage - server) <= DAY ? fromPage : server;
}

/** A start or finish from another day (a rehearsal, or the event moved) doesn't count. */
export function onlyThisDay<B extends Block>(block: B, dayStartsAt: number): B {
  if (block.startedAt !== undefined && isOnDay(dayStartsAt, block.startedAt)) return block;
  return { ...block, startedAt: undefined, doneAt: undefined };
}

const wholeMinutes = (ms: number) => Math.max(0, Math.floor(ms / MINUTE));

/** Blocks in day order with expected times, and the times they would have had with no delay. */
function plan<B extends Block>(input: B[], dayStartsAt: number, now: number) {
  const at = (minutes: number) => dayStartsAt + minutes * MINUTE;
  // Away from the event day the clock pushes nothing, so the plan shows as written.
  const clock = isOnDay(dayStartsAt, now) ? now : dayStartsAt;
  const blocks = input.map((b, index) => ({ ...onlyThisDay(b, dayStartsAt), index }))
    .sort((a, b) => a.plannedStartMin - b.plannedStartMin || a.index - b.index);

  let latest: (typeof blocks)[number] | undefined;
  for (const b of blocks) if (b.startedAt !== undefined && b.startedAt >= (latest?.startedAt ?? 0)) latest = b;

  // Nothing waiting can start before now, before what is running ends, or before the last finish.
  let free = clock;
  for (const b of blocks) {
    if (b.startedAt !== undefined) free = Math.max(free, b.doneAt ?? b.startedAt + b.lengthMin * MINUTE);
  }

  let undelayedFree = dayStartsAt;
  let nextFound = false;
  return blocks.map((b) => {
    const planned = at(b.plannedStartMin);
    const length = b.lengthMin * MINUTE;
    let state: BlockState;
    let expectedStart: number;
    let expectedEnd: number;
    if (b.startedAt !== undefined) {
      state = b.doneAt === undefined ? "running" : "done";
      expectedStart = b.startedAt;
      expectedEnd = b.doneAt ?? Math.max(b.startedAt + length, clock);
    } else if (latest && b.plannedStartMin < latest.plannedStartMin) {
      state = "skipped";
      expectedStart = planned;
      expectedEnd = planned + length;
    } else {
      state = nextFound ? "later" : "next";
      nextFound = true;
      expectedStart = Math.max(planned, free);
      expectedEnd = expectedStart + length;
      free = expectedEnd;
    }
    // A plan that overlaps itself isn't a delay, so compare with the plan run one block at a time.
    const undelayedStart = state === "skipped" ? planned : Math.max(planned, undelayedFree);
    const undelayedEnd = undelayedStart + length;
    if (state !== "skipped") undelayedFree = undelayedEnd;
    const over = b.mustEndMin === undefined || state === "done" || state === "skipped" ? 0 : Math.max(0, expectedEnd - at(b.mustEndMin));
    return { ...b, state, expectedStart, expectedEnd, undelayedStart, undelayedEnd, over, missesMustEndBy: wholeMinutes(over) };
  });
}
type Planned = ReturnType<typeof plan<Block>>[number];
const isWaiting = (b: Planned) => b.state === "next" || b.state === "later";

/** Every block in day order, with its state and expected times. */
export function projectDay<B extends Block>(blocks: B[], dayStartsAt: number, now: number): (B & Projection)[] {
  return plan(blocks, dayStartsAt, now).map(({ index: _i, undelayedStart: _s, undelayedEnd: _e, over: _o, ...b }) => b as unknown as B & Projection);
}

/** How many whole minutes the day is running behind. Never negative. */
export function delayMinutes(blocks: Block[], dayStartsAt: number, now: number): number {
  if (!isOnDay(dayStartsAt, now)) return 0;
  const day = plan(blocks, dayStartsAt, now);
  const running = day.filter((b) => b.state === "running");
  if (running.length > 0) return wholeMinutes(Math.max(...running.map((b) => b.expectedEnd - b.undelayedEnd)));
  const next = day.find((b) => b.state === "next");
  return next ? wholeMinutes(next.expectedStart - next.undelayedStart) : 0;
}

export function delaySentence(minutes: number): string {
  return minutes <= 0 ? "On time" : `${minutes} ${minutes === 1 ? "minute" : "minutes"} behind`;
}

/**
 * Ways to catch up: one waiting block made shorter, never below its shortest length and
 * never by more than helps. Each stands alone; work them out again after using one.
 * `index` is the block's place in the list passed in.
 */
export function suggestions(blocks: Block[], dayStartsAt: number, now: number): Suggestion[] {
  if (!isOnDay(dayStartsAt, now)) return [];
  const before = plan(blocks, dayStartsAt, now);
  const found: Suggestion[] = [];
  before.forEach((b, place) => {
    const spare = b.lengthMin - b.shortestMin;
    if (!isWaiting(b) || spare <= 0) return;
    const after = plan(blocks.map((x, i) => (i === b.index ? { ...x, lengthMin: x.shortestMin } : x)), dayStartsAt, now);
    const following = before.findIndex((x, i) => i > place && isWaiting(x));
    const next = before[following];
    // Time won back for the block after it, or for its own end if it's the last.
    let gain = next
      ? Math.min(next.expectedStart - after[following]!.expectedStart, next.expectedStart - next.undelayedStart)
      : Math.min(b.expectedEnd - after[place]!.expectedEnd, b.expectedEnd - b.undelayedEnd);
    before.forEach((x, i) => {
      if (i >= place && x.over > 0) gain = Math.max(gain, Math.min(x.over, x.expectedEnd - after[i]!.expectedEnd));
    });
    if (gain < MINUTE) return;
    const savesMin = Math.min(spare, Math.ceil(gain / MINUTE));
    found.push({ index: b.index, fromMin: b.lengthMin, toMin: b.lengthMin - savesMin, savesMin });
  });
  return found.sort((a, b) => b.savesMin - a.savesMin);
}
