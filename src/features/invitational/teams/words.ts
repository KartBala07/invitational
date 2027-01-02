export type TeamStatus = "requested" | "accepted" | "waitlisted" | "withdrawn";
export const STATUS_WORD: Record<TeamStatus, string> = {
  requested: "Requested", accepted: "Accepted", waitlisted: "Waitlisted", withdrawn: "Withdrawn",
};
export const STATUSES: TeamStatus[] = ["requested", "accepted", "waitlisted", "withdrawn"];
export const CHECK_IN_WORD = { none: "Not checked in", phone: "Checked in by phone", confirmed: "Checked in" } as const;

export const presence = (t: { checkIn: keyof typeof CHECK_IN_WORD; checkedOut: boolean }) => (t.checkedOut ? "Checked out" : CHECK_IN_WORD[t.checkIn]);

/** "9 people", and how far over the limit that is, if there is one. */
export const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;
export const overLimit = (n: number | null, most: number | null | undefined) => (n !== null && most != null && n > most ? `Over the limit of ${most} people per team` : null);

/** Search by part of a number or name. */
export function matches(team: { number: number; name: string }, search: string): boolean {
  const wanted = search.trim().toLowerCase();
  return String(team.number).startsWith(wanted) || team.name.toLowerCase().includes(wanted);
}
