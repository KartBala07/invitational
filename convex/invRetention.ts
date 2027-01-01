/**
 * Deletes what the app no longer needs. Runs daily from crons.ts.
 *
 * Staff accounts are kept: they aren't team contacts, and an owner removes them
 * on the Staff page. See docs/DEPLOY.md.
 */
import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { getEvent } from "./invEvent";
import { logHistory } from "./invLib/history";
import { CONTACT_RETENTION_MS, DAY } from "./invLib/time";

/** Rows per run. Small enough for one transaction with room to spare. */
export const BATCH = 100;
const OLD_LINK_MS = 30 * DAY;

/**
 * Delete every team contact 30 days after the event, and clear the free text
 * that may hold personal details. Each run does one batch, then schedules the
 * next, and checks the event date again, so moving the event later stops it.
 * Contacts first: they matter most if a later step fails. Safe to run at any time.
 */
export const deleteContacts = internalMutation({
  args: {
    step: v.optional(v.union(v.literal("contacts"), v.literal("checkIns"), v.literal("teams"))),
    cursor: v.optional(v.string()),
    changed: v.optional(v.boolean()),
  },
  returns: v.null(),
  handler: async (ctx, { step = "contacts", cursor, changed = false }): Promise<null> => {
    const event = await getEvent(ctx);
    if (!event || Date.now() < event.endsAt + CONTACT_RETENTION_MS) return null;
    const again = async (next: { step: "contacts" | "checkIns" | "teams"; cursor?: string; changed: boolean }) => {
      await ctx.scheduler.runAfter(0, internal.invRetention.deleteContacts, next);
      return null;
    };

    if (step === "contacts") {
      const rows = await ctx.db.query("invContacts").take(BATCH);
      for (const row of rows) await ctx.db.delete("invContacts", row._id);
      return await again({ step: rows.length === BATCH ? "contacts" : "checkIns", changed: changed || rows.length > 0 });
    }

    const page = { numItems: BATCH, cursor: cursor ?? null };
    if (step === "checkIns") {
      const found = await ctx.db.query("invCheckIns").paginate(page);
      for (const row of found.page) {
        if (row.contactId === undefined && row.needs === undefined) continue;
        await ctx.db.patch("invCheckIns", row._id, { contactId: undefined, needs: undefined });
        changed = true;
      }
      return await again(found.isDone ? { step: "teams", changed } : { step, cursor: found.continueCursor, changed });
    }

    const found = await ctx.db.query("invTeams").paginate(page);
    for (const row of found.page) {
      if (row.needs === undefined && row.notes === undefined) continue;
      await ctx.db.patch("invTeams", row._id, { needs: undefined, notes: undefined });
      changed = true;
    }
    if (!found.isDone) return await again({ step, cursor: found.continueCursor, changed });

    // A run that found nothing new says nothing.
    if (changed || event.contactsDeletedAt === undefined) {
      await ctx.db.patch("invEvent", event._id, { contactsDeletedAt: Date.now() });
      await logHistory(ctx, "system", "Deleted team contact details");
    }
    return null;
  },
});

const LINK_TABLES = ["invInvites", "invCheckInCodes", "invTeamLinks"] as const;

/** Delete invites, QR codes and team links that stopped working at least 30 days ago. */
export const deleteOldLinks = internalMutation({
  args: {
    table: v.optional(v.union(v.literal("invInvites"), v.literal("invCheckInCodes"), v.literal("invTeamLinks"))),
    cursor: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, { table = "invInvites", cursor }): Promise<null> => {
    const cutoff = Date.now() - OLD_LINK_MS;
    const found = await ctx.db.query(table)
      .withIndex("by_creation_time", (q) => q.lt("_creationTime", cutoff))
      .paginate({ numItems: BATCH, cursor: cursor ?? null });
    for (const row of found.page) {
      const usedAt = "usedAt" in row ? row.usedAt : undefined;
      const ended = Math.min(row.expiresAt, row.revokedAt ?? Infinity, usedAt ?? Infinity);
      if (ended < cutoff) await ctx.db.delete(table, row._id);
    }
    const next = found.isDone ? LINK_TABLES[LINK_TABLES.indexOf(table) + 1] : table;
    if (next) {
      await ctx.scheduler.runAfter(0, internal.invRetention.deleteOldLinks, {
        table: next, ...(found.isDone ? {} : { cursor: found.continueCursor }),
      });
    }
    return null;
  },
});
