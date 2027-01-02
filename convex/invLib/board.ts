/** What a TV receives. This type is the allow list: nothing else may be sent. */
export type BoardTeam = {
  n: number; name: string;
  /** 1 to 3. Only sent when an empty place comes before this team. TVs that don't know it yet still show the team. */
  place?: number;
};
/** Only the teams that are there. An empty place isn't sent, so an empty alliance is an empty list. */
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
