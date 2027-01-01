import type { QueryCtx } from "./_generated/server";

/** The newest urgent announcement for everyone that should be on the TV now. */
export async function tvAnnouncement(_ctx: QueryCtx, _now: number): Promise<string | null> {
  return await Promise.resolve(null);
}
