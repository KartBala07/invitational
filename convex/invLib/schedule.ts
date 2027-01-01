/** Pure schedule rules. No database or clock access: the time is passed in. */
import type { Doc } from "../_generated/dataModel";

export type Block = Pick<
  Doc<"invBlocks">, "title" | "plannedStartMin" | "lengthMin" | "shortestMin" | "mustEndMin" | "startedAt" | "doneAt"
>;

/** How many whole minutes the day is running behind. Never negative. */
export function delayMinutes(_blocks: Block[], _dayStartsAt: number, _now: number): number {
  return 0;
}
