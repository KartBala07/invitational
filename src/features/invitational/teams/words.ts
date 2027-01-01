export type TeamStatus = "requested" | "accepted" | "waitlisted" | "withdrawn";
export const STATUS_WORD: Record<TeamStatus, string> = {
  requested: "Requested", accepted: "Accepted", waitlisted: "Waitlisted", withdrawn: "Withdrawn",
};
export const STATUSES: TeamStatus[] = ["requested", "accepted", "waitlisted", "withdrawn"];
export const CHECK_IN_WORD = { none: "Not checked in", phone: "Checked in by phone", confirmed: "Checked in" } as const;

/** Search by part of a number or name. */
export function matches(team: { number: number; name: string }, search: string): boolean {
  const wanted = search.trim().toLowerCase();
  return String(team.number).startsWith(wanted) || team.name.toLowerCase().includes(wanted);
}
