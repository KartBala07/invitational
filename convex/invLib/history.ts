import type { MutationCtx } from "../_generated/server";
import type { Staff } from "../access";

/**
 * Log who changed what. `subject` is for things like "Team 9991" or "Match 25".
 * Never pass contact details, tokens, codes, or text typed by the public.
 */
export async function logHistory(
  ctx: MutationCtx, by: Staff | "public" | "system", action: string, subject?: string,
): Promise<void> {
  await ctx.db.insert("invHistory", {
    at: Date.now(),
    ...(typeof by === "string" ? {} : { by: by._id }),
    byLabel: by === "public" ? "Public form" : by === "system" ? "System" : by.name,
    action,
    ...(subject === undefined ? {} : { subject }),
  });
}
