/** What a TV receives. This type is the allow list: nothing else may be sent. */
export type BoardTeam = { n: number; name: string };
export type BoardMatch = { label: string; red: BoardTeam[]; blue: BoardTeam[] };
export type Board = {
  /** Changes when a new site version ships, so the TV knows to reload. */
  build: string;
  /** Server time, and minutes to add to UTC for the event's local time. */
  now: number;
  utcOffsetMin: number;
  eventName: string;
  phase: "waiting" | "running" | "finished";
  onField: BoardMatch | null;
  queuing: BoardMatch | null;
  /** The matches after the one being queued, soonest first, at most 6. */
  next: BoardMatch[];
  delayMin: number;
  announcement: string | null;
};
