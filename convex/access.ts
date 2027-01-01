/**
 * The only place that decides who may do what.
 * To move this app behind another sign-in system, replace this one file.
 */
import { getAuthUserId } from "@convex-dev/auth/server";
import type { Doc } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { fail } from "./invLib/errors";

export type Staff = Doc<"invUsers">;
export type Role = Staff["role"];

/** The signed-in staff member, or null. A removed person is null immediately. */
export async function getStaff(ctx: QueryCtx | MutationCtx): Promise<Staff | null> {
  const id = await getAuthUserId<"invUsers">(ctx);
  if (id === null) return null;
  const user = await ctx.db.get("invUsers", id);
  if (!user?.active) return null;
  // People who joined with an event code lose access when it ends or is turned off.
  if (!user.emailHash && (!user.codeHash || (user.codeExpiresAt ?? 0) <= Date.now())) return null;
  return user;
}

async function requireRole(ctx: QueryCtx | MutationCtx, roles: Role[]): Promise<Staff> {
  const user = await getStaff(ctx);
  if (!user) fail("NOT_SIGNED_IN", "Sign in to do that.");
  if (!roles.includes(user.role)) fail("NOT_ALLOWED", "Your account can't do that.");
  return user;
}

/** Owners only: staff, settings, demo data. */
export const requireOwner = (ctx: QueryCtx | MutationCtx) => requireRole(ctx, ["owner"]);
/** Owners and organizers. The lowest role that may see outside contact details. */
export const requireOrganizer = (ctx: QueryCtx | MutationCtx) => requireRole(ctx, ["owner", "organizer"]);
/** Anyone on staff, including queuers and volunteers. Never return contact details behind this. */
export const requireQueuer = (ctx: QueryCtx | MutationCtx) => requireRole(ctx, ["owner", "organizer", "queuer"]);
