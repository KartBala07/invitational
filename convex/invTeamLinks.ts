/** Private links that let a team see and fix its own details. */
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireOrganizer } from "./access";
import { teamList } from "./invAnnouncements";
import { expiry, getEvent } from "./invEvent";
import { mergeContact, readContact, replaceMainContact, teamContacts } from "./invLib/contacts";
import { fail } from "./invLib/errors";
import { encryptionReady } from "./invLib/fieldCrypto";
import { logHistory } from "./invLib/history";
import { limits } from "./invLib/limits";
import { hashToken, looksLikeToken, newToken } from "./invLib/tokens";
import { cleanHeadcount, cleanNeeds, cleanTeamName } from "./invTeams";

/** Turn off a team's links. Each new link turns off the others, so a live one is among the newest. */
async function revokeLinks(ctx: MutationCtx, teamId: Id<"invTeams">): Promise<boolean> {
  const recent = await ctx.db.query("invTeamLinks").withIndex("by_teamId", (q) => q.eq("teamId", teamId)).order("desc").take(50);
  const live = recent.filter((l) => l.revokedAt === undefined);
  for (const l of live) await ctx.db.patch("invTeamLinks", l._id, { revokedAt: Date.now() });
  return live.some((l) => l.expiresAt > Date.now());
}

/** Make a link and turn off the old one. The token is returned this once and never stored. */
export const create = mutation({
  args: { teamId: v.id("invTeams") },
  returns: v.object({ token: v.string(), expiresAt: v.number() }),
  handler: async (ctx, { teamId }) => {
    const me = await requireOrganizer(ctx);
    const team = await ctx.db.get("invTeams", teamId);
    if (!team) fail("NOT_FOUND", "That team isn't on the list any more.");
    const event = await getEvent(ctx);
    if (!event) fail("NOT_READY", "Set up the event first, in Settings.");
    const expiresAt = expiry.teamLink(event.endsAt);
    if (expiresAt <= Date.now()) fail("EXPIRED", "The event is over. Change its date in Settings to make a new link.");
    await revokeLinks(ctx, teamId);
    const token = newToken();
    await ctx.db.insert("invTeamLinks", {
      teamId, tokenHash: await hashToken("team", token), createdAt: Date.now(), expiresAt,
    });
    await logHistory(ctx, me, "Made a private link", `Team ${team.number}`);
    return { token, expiresAt };
  },
});

export const turnOff = mutation({
  args: { teamId: v.id("invTeams") },
  returns: v.null(),
  handler: async (ctx, { teamId }) => {
    const me = await requireOrganizer(ctx);
    const team = await ctx.db.get("invTeams", teamId);
    if (team && (await revokeLinks(ctx, teamId))) await logHistory(ctx, me, "Turned off the private link", `Team ${team.number}`);
    return null;
  },
});

/** The team's live link dates, or null. Never the link itself. */
export const status = query({
  args: { teamId: v.id("invTeams") },
  returns: v.union(v.null(), v.object({ createdAt: v.number(), expiresAt: v.number() })),
  handler: async (ctx, { teamId }) => {
    await requireOrganizer(ctx);
    const newest = await ctx.db.query("invTeamLinks").withIndex("by_teamId", (q) => q.eq("teamId", teamId)).order("desc").first();
    if (!newest || newest.revokedAt !== undefined || newest.expiresAt <= Date.now()) return null;
    return { createdAt: newest.createdAt, expiresAt: newest.expiresAt };
  },
});

async function openLink(ctx: QueryCtx | MutationCtx, token: string): Promise<{ link: Doc<"invTeamLinks">; team: Doc<"invTeams"> } | null> {
  if (!looksLikeToken(token)) return null;
  const tokenHash = await hashToken("team", token);
  const link = await ctx.db.query("invTeamLinks").withIndex("by_tokenHash", (q) => q.eq("tokenHash", tokenHash)).unique();
  if (!link || link.revokedAt !== undefined || link.expiresAt <= Date.now()) return null;
  const team = await ctx.db.get("invTeams", link.teamId);
  return team && { link, team };
}

/**
 * Public: the team's own details. The 256-bit link is the proof of who is asking, so it may show
 * the team's own main contact. Never notes, status, fee, forms, pit, or contacts from the check-in form.
 */
export const view = query({
  args: { token: v.string() },
  returns: v.union(v.null(), v.object({
    number: v.number(), name: v.string(), headcount: v.union(v.number(), v.null()), needs: v.string(),
    contactName: v.string(), contactEmail: v.string(), contactPhone: v.string(),
  })),
  handler: async (ctx, { token }) => {
    const open = await openLink(ctx, token);
    if (!open) return null;
    const { team } = open;
    const [main] = await teamContacts(ctx, team._id);
    // The public QR form isn't proof of identity, so a contact from it is for organizers only.
    const contact = main && main.source !== "checkin" ? await readContact(main) : undefined;
    return {
      number: team.number, name: team.name, headcount: team.headcount ?? null, needs: team.needs ?? "",
      contactName: contact?.name ?? "", contactEmail: contact?.email ?? "", contactPhone: contact?.phone ?? "",
    };
  },
});

/** Public, through the private link: announcements for everyone and for teams. Text and time only. */
export const news = query({
  args: { token: v.string() },
  returns: v.array(v.object({ text: v.string(), urgent: v.boolean(), at: v.number() })),
  handler: async (ctx, { token }) => ((await openLink(ctx, token)) ? await teamList(ctx) : []),
});

/** Public, through the private link: save what the team changed, and leave the rest alone. Returns failures so limits still count. */
export const save = mutation({
  args: {
    token: v.string(), name: v.optional(v.string()), headcount: v.optional(v.number()), needs: v.optional(v.string()),
    contactName: v.optional(v.string()), contactEmail: v.optional(v.string()), contactPhone: v.optional(v.string()),
  },
  returns: v.union(v.object({ status: v.literal("done") }), v.object({ status: v.literal("error"), message: v.string() })),
  handler: async (ctx, args) => {
    const error = (message: string) => ({ status: "error" as const, message });
    const open = await openLink(ctx, args.token);
    if (!open) {
      const { ok } = await limits.limit(ctx, "badTokenOverall");
      return error(ok ? "This link has stopped working. Ask the organizers for a new one." : "Too many tries. Wait a minute and try again.");
    }
    const { link, team } = open;
    if (!(await limits.limit(ctx, "teamLinkPerLink", { key: link._id })).ok) return error("That's a lot of changes at once. Wait a minute and try again.");

    const name = cleanTeamName(args.name ?? team.name);
    if (!name.ok) return error(name.message);
    const headcount = args.headcount === undefined ? { ok: true as const, value: team.headcount } : cleanHeadcount(args.headcount);
    if (!headcount.ok) return error(headcount.message);
    const needs = cleanNeeds(args.needs ?? team.needs ?? "");
    if (!needs.ok) return error(needs.message);
    const contactTyped = args.contactName !== undefined || args.contactEmail !== undefined || args.contactPhone !== undefined;
    const [main] = await teamContacts(ctx, team._id);
    const contact = contactTyped ? await mergeContact(main && main.source !== "checkin" ? main : undefined, args) : null;
    if (contact && !contact.ok) return error(contact.message);
    if (!encryptionReady()) return error("Changes can't be saved yet. Please try again later.");

    await ctx.db.patch("invTeams", team._id, { name: name.value, headcount: headcount.value, needs: needs.value || undefined });
    if (contact) await replaceMainContact(ctx, team._id, contact.value, "team");
    await logHistory(ctx, "public", "The team changed its own details", `Team ${team.number}`);
    return { status: "done" as const };
  },
});
