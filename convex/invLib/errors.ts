import { ConvexError } from "convex/values";

export type ErrorCode =
  | "NOT_SIGNED_IN" | "NOT_ALLOWED" | "INVALID" | "NOT_FOUND" | "CONFLICT" | "RATE_LIMITED" | "NOT_READY" | "EXPIRED";

/**
 * An expected failure with a message that is safe to show.
 * Throwing rolls back everything in the mutation, including rate-limit counts.
 * Public endpoints must therefore RETURN failures; only throw for signed-in staff.
 */
export function fail(code: ErrorCode, message: string): never {
  throw new ConvexError({ code, message });
}
