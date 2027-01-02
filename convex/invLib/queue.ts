/** Pure queue rules. Each takes the queue as it is and says what it becomes. No database or clock access. */

/** Orders of matches. Missing means none. */
export type QueueState = { onField?: number; queuing?: number; finished: boolean };
export type QueueMatch = { order: number; skipped: boolean; /** Has been on the field and left it. */ played?: boolean };
export type StepAction = "call" | "skip" | "jump";
/** What a step changes: the queue, and at most one match's skipped flag. */
export type Change = { after: QueueState; setSkipped?: { order: number; skipped: boolean } };
export type Step = ({ ok: true } & Change) | { ok: false; message: string };

const no = (message: string): Step => ({ ok: false, message });
const put = (onField: number | undefined, queuing: number | undefined, finished = false): QueueState => ({
  ...(onField === undefined ? {} : { onField }), ...(queuing === undefined ? {} : { queuing }), finished,
});

/**
 * The soonest match after `order` that still has to be played. Use 0 for the first of the day.
 * After a jump back, the match on the field and the ones already played come later in the list. They don't play again.
 * After a jump ahead, the matches passed over come once nothing later is left, so none is forgotten.
 */
export function nextAfter(matches: QueueMatch[], order: number, onField?: number): number | undefined {
  const left = matches.filter((m) => !m.skipped && !m.played && m.order !== onField && m.order !== order).map((m) => m.order);
  const later = left.filter((o) => o > order);
  const pool = later.length > 0 ? later : left;
  return pool.length > 0 ? Math.min(...pool) : undefined;
}

/** Nothing has been called yet, or every step has been undone. */
export const notStarted = (q: QueueState) => q.onField === undefined && q.queuing === undefined && !q.finished;

export function callNext(q: QueueState, matches: QueueMatch[]): Step {
  if (matches.length === 0) return no("There are no matches yet. An organizer can add them on the Matches page.");
  if (q.finished && nextAfter(matches, 0) === undefined) return no("Every match has been called.");
  // The start of the day, or a match added after the last one.
  if (notStarted(q) || q.finished) {
    const first = nextAfter(matches, 0);
    return { ok: true, after: put(undefined, first, first === undefined) };
  }
  if (q.queuing === undefined) {
    // Nothing was waiting. A match added since then queues now, and the one on the field stays. Otherwise the last match leaves.
    const added = nextAfter(matches, q.onField!, q.onField);
    return { ok: true, after: added === undefined ? put(undefined, undefined, true) : put(q.onField, added) };
  }
  return { ok: true, after: put(q.queuing, nextAfter(matches, q.queuing, q.onField)) };
}

export function skip(q: QueueState, matches: QueueMatch[]): Step {
  if (q.queuing === undefined) return no("No match is queuing, so there's nothing to skip.");
  const next = nextAfter(matches, q.queuing, q.onField);
  return {
    ok: true,
    // An empty field with nothing queuing would look like the start of the day.
    after: put(q.onField, next, q.onField === undefined && next === undefined),
    setSkipped: { order: q.queuing, skipped: true },
  };
}

export function jump(q: QueueState, matches: QueueMatch[], to: number): Step {
  const target = matches.find((m) => m.order === to);
  if (!target) return no("That match isn't on the list any more. Choose another.");
  if (q.queuing === to) return no("That match is already queuing.");
  if (q.onField === to) return no("That match is on the field now.");
  return {
    ok: true, after: put(q.onField, to),
    ...(target.skipped ? { setSkipped: { order: to, skipped: false } } : {}),
  };
}

/** The change that takes back a saved step exactly. */
export function undoOf(step: { action: StepAction; before: QueueState; skippedOrder?: number }): Change {
  return {
    after: step.before,
    // A skip turned the flag on. A jump turned it off.
    ...(step.skippedOrder === undefined ? {} : { setSkipped: { order: step.skippedOrder, skipped: step.action === "jump" } }),
  };
}

/** Matches up to this order have been part of a step, so moving them would break the queue or Undo. */
export function usedThrough(q: QueueState, past: QueueState[]): number {
  return Math.max(0, ...[q, ...past].flatMap((s) => [s.onField ?? 0, s.queuing ?? 0]));
}

/** Matches that have been on the field and aren't now. */
export function playedOrders(q: QueueState, past: QueueState[]): Set<number> {
  const played = new Set(past.flatMap((s) => (s.onField === undefined ? [] : [s.onField])));
  if (q.onField !== undefined) played.delete(q.onField);
  return played;
}
