import { ConvexError } from "convex/values";

/** A message that is safe and useful to show for anything a server call throws. */
export function messageFor(error: unknown): string {
  if (error instanceof ConvexError) {
    const data: unknown = error.data;
    if (typeof data === "object" && data !== null && "message" in data && typeof data.message === "string") return data.message;
  }
  return "That didn't work. Check your connection and try again.";
}
