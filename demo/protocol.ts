/** What a tab and the backend say to each other. */
export type Kind = "query" | "mutation" | "action";
export type ToBackend =
  | { type: "call"; id: number; kind: Kind; name: string; args: Record<string, unknown>; token: string | null }
  | { type: "watch"; id: number; name: string; args: Record<string, unknown>; token: string | null }
  | { type: "stop"; id: number }
  | { type: "http"; id: number; method: string; path: string; headers: Record<string, string>; body: string | null }
  | { type: "reset" };
export type Failure = { message: string; data?: unknown };
export type ToTab =
  | { type: "ready"; event: string }
  | { type: "done"; id: number; value?: unknown; error?: Failure }
  | { type: "http"; id: number; status: number; text: string }
  | { type: "reload" }
  /** The event couldn't be made or opened. */
  | { type: "broken"; why: string };
export const DEMO_OWNER = { email: "owner@example.com", password: "a fake event needs no secret" };
