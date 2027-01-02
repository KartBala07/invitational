/** Pure rules for fair turns. No database or clock access. */
import { teamsIn, type Sides } from "./matches";

/** A team on the ready list. */
export type Turn = { number: number; played: number; readyAt: number };

/** Who goes first: the fewest matches played, then the longest wait. The number settles a tie, so everyone sees the same order. */
export const byTurn = (a: Turn, b: Turn) => a.played - b.played || a.readyAt - b.readyAt || a.number - b.number;

/** Up to six teams for the next match, in turn. Busy teams are queuing, on the field or in a match still to come. */
export function suggest(ready: (Turn & { busy: boolean })[]): number[] {
  return ready.filter((t) => !t.busy).sort(byTurn).slice(0, 6).map((t) => t.number);
}

type Match = Sides & { order: number; label: string; skipped: boolean };
type Queue = { onField?: number; queuing?: number; played: number[] };

/** How many matches each team has played. One counts from the moment it's on the field, for the teams in it. A replay doesn't count again. */
export function playedCounts(matches: Match[], queue: Queue): Map<number, number> {
  const counts = new Map<number, number>();
  for (const m of matches) {
    if (m.order !== queue.onField && !queue.played.includes(m.order)) continue;
    for (const n of teamsIn(m)) counts.set(n, (counts.get(n) ?? 0) + 1);
  }
  return counts;
}

export type Busy = { where: "onField" | "queuing" | "coming"; label: string };

/** The soonest match each busy team is in. A skipped match isn't to come. */
export function busyTeams(matches: Match[], queue: Queue): Map<number, Busy> {
  const busy = new Map<number, Busy>();
  const rank = { onField: 0, queuing: 1, coming: 2 };
  for (const m of matches) {
    const where = m.order === queue.onField ? "onField" : m.order === queue.queuing ? "queuing" : "coming";
    if (where === "coming" && (m.skipped || queue.played.includes(m.order))) continue;
    for (const n of teamsIn(m)) {
      const now = busy.get(n);
      if (!now || rank[where] < rank[now.where]) busy.set(n, { where, label: m.label });
    }
  }
  return busy;
}

/** One more than the highest match number so far. Names like "Final 1" don't count. */
export const nextNumber = (labels: string[]) => String(Math.max(0, ...labels.filter((l) => /^\d{1,6}$/.test(l)).map(Number)) + 1);
