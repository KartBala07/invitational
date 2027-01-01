/** Who is on staff: invites, event codes, roles and removing people. */
import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireOrganizer, requireOwner } from "./access";
import { EVENT_CODE_LENGTH, endAllSessions } from "./invAccounts";
import { MAX_PEOPLE, expiry, getEvent } from "./invEvent";
import { fail } from "./invLib/errors";
import { decryptField, newCryptoId } from "./invLib/fieldCrypto";
import { logHistory } from "./invLib/history";
import { HOUR } from "./invLib/time";
import { hashToken, newCode, newToken } from "./invLib/tokens";
import { cleanLine } from "./invLib/validate";
import { vRole } from "./schema";

const INVITE_LIFE = 48 * HOUR;
/** Made in any 48 hours, used or not. Keeps every read of recent invites complete. */
const MAX_RECENT_INVITES = 200;
const vInviteRole = v.union(v.literal("organizer"), v.literal("queuer"));
type Invite = Doc<"invInvites">;
type Person = Doc<"invUsers">;

const a = { owner: "an owner", organizer: "an organizer", queuer: "a queuer" } as const;

function personName(raw: string): string {
  const name = cleanLine(raw, "Name", 60);
  return name.ok ? name.value : fail("INVALID", name.message);
}

/** Every invite that could still be live: they end 48 hours after they are made. */
async function recentInvites(ctx: QueryCtx | MutationCtx): Promise<Invite[]> {
  return await ctx.db.query("invInvites")
    .withIndex("by_creation_time", (q) => q.gte("_creationTime", Date.now() - INVITE_LIFE - HOUR))
    .take(MAX_RECENT_INVITES);
}
const isPending = (invite: Invite) =>
  invite.usedAt === undefined && invite.revokedAt === undefined && invite.expiresAt > Date.now();

/** Removed people keep their row, so history and issues still show a name. That makes this a limit on everyone ever added. */
async function requireRoom(ctx: MutationCtx, pending: number): Promise<void> {
  const people = await ctx.db.query("invUsers").take(MAX_PEOPLE);
  if (people.length + pending >= MAX_PEOPLE) fail("CONFLICT", `This app can hold ${MAX_PEOPLE} people, and it's full.`);
}

/** The token is in the reply and nowhere else. */
export const invite = mutation({
  args: { name: v.string(), role: vInviteRole },
  returns: v.object({ token: v.string(), expiresAt: v.number() }),
  handler: async (ctx, args) => {
    const by = await requireOrganizer(ctx);
    if (args.role !== "queuer" && by.role !== "owner") fail("NOT_ALLOWED", "Only an owner can invite an organizer.");
    const name = personName(args.name);
    const recent = await recentInvites(ctx);
    if (recent.length >= MAX_RECENT_INVITES) fail("CONFLICT", "Too many invites were made in the last two days. Wait a while, or use event codes.");
    await requireRoom(ctx, recent.filter(isPending).length);
    const token = newToken();
    const expiresAt = Date.now() + INVITE_LIFE;
    await ctx.db.insert("invInvites", { tokenHash: await hashToken("invite", token), name, role: args.role, createdBy: by._id, expiresAt });
    await logHistory(ctx, by, `Invited ${a[args.role]}`, name);
    return { token, expiresAt };
  },
});

/** Organizers see the invites they could have made themselves. */
export const pendingInvites = query({
  args: {},
  returns: v.array(v.object({
    id: v.id("invInvites"), name: v.string(), role: vInviteRole, invitedBy: v.string(), expiresAt: v.number(),
  })),
  handler: async (ctx) => {
    const by = await requireOrganizer(ctx);
    const pending = (await recentInvites(ctx)).filter((i) => isPending(i) && (by.role === "owner" || i.role === "queuer"));
    return await Promise.all(pending.map(async (i) => ({
      id: i._id, name: i.name, role: i.role, expiresAt: i.expiresAt,
      invitedBy: (await ctx.db.get("invUsers", i.createdBy))?.name ?? "Someone",
    })));
  },
});

export const revokeInvite = mutation({
  args: { id: v.id("invInvites") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const by = await requireOrganizer(ctx);
    const found = await ctx.db.get("invInvites", id);
    if (!found) fail("NOT_FOUND", "That invite is gone.");
    if (found.role !== "queuer" && by.role !== "owner") fail("NOT_ALLOWED", "Only an owner can turn off that invite.");
    if (found.usedAt !== undefined) fail("CONFLICT", `${found.name} already used this invite. Remove them from the staff list instead.`);
    if (found.revokedAt !== undefined) return null;
    await ctx.db.patch("invInvites", id, { revokedAt: Date.now() });
    await logHistory(ctx, by, "Turned off an invite", found.name);
    return null;
  },
});

/** After someone loses a role, turn off the unused invites they could no longer make. */
async function revokeInvitesBy(ctx: MutationCtx, person: Person, roleNow: Person["role"] | "none"): Promise<void> {
  for (const i of await recentInvites(ctx)) {
    const stillAllowed = roleNow === "owner" || (roleNow === "organizer" && i.role === "queuer");
    if (i.createdBy === person._id && isPending(i) && !stillAllowed) {
      await ctx.db.patch("invInvites", i._id, { revokedAt: Date.now() });
    }
  }
}

const vCode = v.object({ code: v.string(), expiresAt: v.number() });

async function freshCode(ctx: MutationCtx) {
  const event = await getEvent(ctx);
  if (!event) fail("NOT_READY", "The event isn't set up yet.");
  const codeExpiresAt = expiry.eventCode(event.endsAt);
  if (codeExpiresAt <= Date.now()) fail("EXPIRED", "The event is over, so a code wouldn't work. Change the event date in Settings first.");
  const code = newCode(EVENT_CODE_LENGTH);
  return {
    saved: { codeHash: await hashToken("eventcode", code), codeExpiresAt },
    shown: { code: code.match(/.{4}/g)!.join("-"), expiresAt: codeExpiresAt },
  };
}

/** For a queuer or volunteer who doesn't want to use an email. */
export const addWithCode = mutation({
  args: { name: v.string() },
  returns: vCode,
  handler: async (ctx, args) => {
    const by = await requireOrganizer(ctx);
    const name = personName(args.name);
    await requireRoom(ctx, (await recentInvites(ctx)).filter(isPending).length);
    const { saved, shown } = await freshCode(ctx);
    // No email, so no encrypted field: cryptoId is only there because the table needs one.
    await ctx.db.insert("invUsers", { name, role: "queuer", active: true, cryptoId: newCryptoId(), ...saved });
    await logHistory(ctx, by, "Added someone with an event code", name);
    return shown;
  },
});

/** Someone active who signs in with an event code. Organizers may manage these people and nobody else. */
async function codePerson(ctx: MutationCtx, id: Person["_id"]): Promise<Person> {
  const person = await ctx.db.get("invUsers", id);
  if (!person?.active) fail("NOT_FOUND", "That person is no longer on staff.");
  if (person.emailHash || person.role !== "queuer") fail("INVALID", `${person.name} doesn't use an event code.`);
  return person;
}

export const replaceCode = mutation({
  args: { id: v.id("invUsers") },
  returns: vCode,
  handler: async (ctx, { id }) => {
    const by = await requireOrganizer(ctx);
    const person = await codePerson(ctx, id);
    const { saved, shown } = await freshCode(ctx);
    await ctx.db.patch("invUsers", id, saved);
    await endAllSessions(ctx, id);
    await logHistory(ctx, by, "Made a new event code", person.name);
    return shown;
  },
});

export const turnOffCode = mutation({
  args: { id: v.id("invUsers") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const by = await requireOrganizer(ctx);
    const person = await codePerson(ctx, id);
    if (!person.codeHash) return null;
    await ctx.db.patch("invUsers", id, { codeHash: undefined, codeExpiresAt: undefined });
    await endAllSessions(ctx, id);
    await logHistory(ctx, by, "Turned off an event code", person.name);
    return null;
  },
});

/** Mutations run as if one at a time, so this can't be passed by two owners at once. */
async function requireAnotherOwner(ctx: MutationCtx, person: Person): Promise<void> {
  if (person.role !== "owner") return;
  const people = await ctx.db.query("invUsers").take(MAX_PEOPLE);
  if (!people.some((p) => p.active && p.role === "owner" && p._id !== person._id)) {
    fail("CONFLICT", "There has to be at least one owner. Make someone else an owner first.");
  }
}

export const changeRole = mutation({
  args: { id: v.id("invUsers"), role: vRole, confirmOwner: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, { id, role, confirmOwner }) => {
    const by = await requireOwner(ctx);
    const person = await ctx.db.get("invUsers", id);
    if (!person?.active) fail("NOT_FOUND", "That person is no longer on staff.");
    if (person.role === role) return null;
    if (!person.emailHash && role !== "queuer") {
      fail("INVALID", `${person.name} signs in with an event code. Remove them, then invite them as an organizer.`);
    }
    if (role === "owner") {
      if (person.role !== "organizer") fail("INVALID", "Make them an organizer first. Only an organizer can become an owner.");
      if (confirmOwner !== true) fail("INVALID", "Confirm that you want to make them an owner.");
    }
    await requireAnotherOwner(ctx, person);
    // Every call reads the role again, so open pages change at once.
    await ctx.db.patch("invUsers", id, { role });
    await revokeInvitesBy(ctx, person, role);
    await logHistory(ctx, by, `Made someone ${a[role]}`, person.name);
    return null;
  },
});

export const remove = mutation({
  args: { id: v.id("invUsers") },
  returns: v.null(),
  handler: async (ctx, { id }) => {
    const by = await requireOwner(ctx);
    const person = await ctx.db.get("invUsers", id);
    if (!person) fail("NOT_FOUND", "That person isn't on staff.");
    if (!person.active) return null;
    await requireAnotherOwner(ctx, person);
    // Clearing the email lets the same address be invited again, and keeps no contact detail we don't need.
    await ctx.db.patch("invUsers", id, {
      active: false, removedAt: Date.now(),
      emailHash: undefined, emailEnc: undefined, codeHash: undefined, codeExpiresAt: undefined,
    });
    await endAllSessions(ctx, id);
    await revokeInvitesBy(ctx, person, "none");
    await logHistory(ctx, by, "Removed someone from staff", person.name);
    return null;
  },
});

async function readEmail(person: Person): Promise<string | null> {
  if (!person.emailEnc) return null;
  try {
    return await decryptField(person.emailEnc, { table: "invUsers", cryptoId: person.cryptoId, field: "email" });
  } catch {
    return null; // One unreadable email must not take down the page for managing access.
  }
}

/** Organizers see who is on staff. Only owners see emails. */
export const list = query({
  args: {},
  returns: v.array(v.object({
    id: v.id("invUsers"), name: v.string(), role: vRole, active: v.boolean(),
    signsInWith: v.union(v.literal("email"), v.literal("code"), v.literal("codeOff"), v.literal("codeEnded"), v.literal("nothing")),
    email: v.optional(v.string()),
  })),
  handler: async (ctx) => {
    const by = await requireOrganizer(ctx);
    const people = await ctx.db.query("invUsers").take(MAX_PEOPLE);
    return await Promise.all(people.map(async (p) => {
      const email = by.role === "owner" ? await readEmail(p) : null;
      return {
        id: p._id, name: p.name, role: p.role, active: p.active,
        signsInWith: !p.active ? "nothing" as const : p.emailHash ? "email" as const : !p.codeHash ? "codeOff" as const
          : (p.codeExpiresAt ?? 0) <= Date.now() ? "codeEnded" as const : "code" as const,
        ...(email === null ? {} : { email }),
      };
    }));
  },
});
